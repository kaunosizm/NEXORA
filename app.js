(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const ACCESS_PASSWORD_SHA256 = "18897f83e2f4620de106e3477708950bc188f32977fa69ee87fee9018936a7ae";
  const SESSION_KEY = "nexora_gate_unlocked";
  const cfg = window.NEXORA_CONFIG || {};
  const state = { db: null, channel: null, seen: new Set(), sending: false, toastTimer: null };

  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[ch]));
  const notify = (message) => {
    const el = $("toast");
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  };
  const showChat = () => {
    $("gate-screen").classList.add("hidden");
    $("chat-screen").classList.remove("hidden");
    $("message-input").focus();
    connectChat();
  };
  const lockChat = () => {
    sessionStorage.removeItem(SESSION_KEY);
    if (state.channel && state.db) state.db.removeChannel(state.channel);
    state.channel = null;
    $("chat-screen").classList.add("hidden");
    $("gate-screen").classList.remove("hidden");
    $("gate-password").value = "";
    $("gate-error").textContent = "";
    $("gate-password").focus();
  };

  $("gate-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const entered = $("gate-password").value;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(entered));
    const enteredHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    if (enteredHash !== ACCESS_PASSWORD_SHA256) {
      $("gate-error").textContent = "Parola hatalı. Tekrar dene.";
      $("gate-password").select();
      return;
    }
    sessionStorage.setItem(SESSION_KEY, "1");
    $("gate-error").textContent = "";
    showChat();
  });
  $("toggle-password").addEventListener("click", () => {
    const input = $("gate-password");
    input.type = input.type === "password" ? "text" : "password";
  });
  $("lock-button").addEventListener("click", lockChat);
  $("message-input").addEventListener("input", () => {
    $("char-count").textContent = $("message-input").value.length + "/30";
  });

  function renderMessage(row) {
    if (!row || state.seen.has(String(row.id))) return;
    state.seen.add(String(row.id));
    const list = $("message-list");
    list.querySelector(".empty-state")?.remove();
    const handle = String(row.username || "").replace(/^@/, "");
    const safeHandle = escapeHtml(handle);
    const item = document.createElement("article");
    item.className = "message-item";
    item.dataset.messageId = String(row.id);
    const initial = escapeHtml((handle[0] || "I").toUpperCase());
    const time = new Date(row.created_at).toLocaleString("tr-TR", { day:"2-digit", month:"short", hour:"2-digit", minute:"2-digit" });
    item.innerHTML = '<div class="message-avatar">' + initial + '</div><div class="message-main"><div class="message-handle">@' + safeHandle + '</div><div class="message-time">' + escapeHtml(time) + '</div></div><a class="open-instagram" href="https://www.instagram.com/' + encodeURIComponent(handle) + '/" target="_blank" rel="noopener noreferrer">Profili aç ↗</a>';
    list.appendChild(item);
    list.scrollTop = list.scrollHeight;
  }

  async function loadMessages() {
    const { data, error } = await state.db.from("instagram_shares")
      .select("id,username,created_at").order("created_at", { ascending: true }).limit(250);
    if (error) throw error;
    $("message-list").innerHTML = "";
    state.seen.clear();
    if (!data || data.length === 0) {
      $("message-list").innerHTML = '<div class="empty-state"><div class="empty-icon">＠</div><strong>Henüz paylaşım yok</strong><span>İlk Instagram kullanıcı adını sen paylaş.</span></div>';
      return;
    }
    data.forEach(renderMessage);
  }

  async function connectChat() {
    if (state.channel) return;
    if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_PUBLISHABLE_KEY) {
      $("connection-label").textContent = "Supabase ayarları eksik";
      notify("Supabase bağlantı ayarları bulunamadı.");
      return;
    }
    try {
      state.db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY, {
        realtime: { params: { eventsPerSecond: 10 } }
      });
      await loadMessages();
      state.channel = state.db.channel("nexora-instagram-chat")
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "instagram_shares" }, payload => renderMessage(payload.new))
        .subscribe((status) => {
          if (status === "SUBSCRIBED") $("connection-label").textContent = "Canlı bağlantı aktif";
          else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") $("connection-label").textContent = "Bağlantı yeniden deneniyor...";
          else $("connection-label").textContent = "Bağlantı kuruluyor...";
        });
    } catch (error) {
      console.error("NEXORA chat connection:", error);
      $("connection-label").textContent = "Bağlantı kurulamadı";
      notify(error.message || "Sohbet yüklenemedi.");
    }
  }

  $("message-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (state.sending) return;
    const username = $("message-input").value.trim().replace(/^@+/, "");
    if (!/^[A-Za-z0-9._]{1,30}$/.test(username) || username.startsWith(".") || username.endsWith(".") || username.includes("..")) {
      notify("Geçerli bir Instagram kullanıcı adı yaz.");
      $("message-input").focus();
      return;
    }
    if (!state.db) {
      notify("Sohbet bağlantısı henüz hazır değil.");
      return;
    }
    state.sending = true;
    $("send-button").disabled = true;
    try {
      const { error } = await state.db.from("instagram_shares").insert({ username });
      if (error) throw error;
      $("message-input").value = "";
      $("char-count").textContent = "0/30";
    } catch (error) {
      notify(error.message || "Kullanıcı adı gönderilemedi.");
    } finally {
      state.sending = false;
      $("send-button").disabled = false;
      $("message-input").focus();
    }
  });

  if (sessionStorage.getItem(SESSION_KEY) === "1") showChat();
})();
