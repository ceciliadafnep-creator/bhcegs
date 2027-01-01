/* ==========================================
   BIGHUG CEGs — MÓDULO DE PESSOAS ONLINE (FRONTEND)
   Arquivo: js/presenca.js
   - Heartbeat autenticado a cada 45s (POST action=presencaHeartbeat)
   - Polling público a cada 45s para visitantes deslogados (GET ?action=presencaListarOnline)
   - Pausa automaticamente em aba oculta (document.hidden) e na janela de abertura de Claim (±30s)
   - Barra compacta de avatares sobrepostos + contador + bolinha verde pulsante
   - Modal "ONLINE AGORA" respeitando Modo Claro e Modo Escuro
   - Clique em qualquer usuário abre o perfil público existente (PerfilUsuario.abrirPerfilPublico)
   ========================================== */
const PresencaOnline = (() => {
  const INTERVALO_MS = 45000;
  let timerId = null;
  let usuariosOnline = [];
  let emExecucao = false;
  let iniciado = false;

  function escaparHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function obterIniciais(nome) {
    const partes = String(nome || "BH").trim().split(/\s+/).filter(Boolean);
    if (partes.length === 0) return "BH";
    if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
    return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
  }

  function devePausarAgora() {
    if (document.hidden) return true;
    if (typeof ClaimsPublico !== "undefined" && typeof ClaimsPublico.estaEmJanelaCriticaAbertura === "function") {
      if (ClaimsPublico.estaEmJanelaCriticaAbertura()) return true;
    }
    return false;
  }

  async function sincronizar(forcar = false) {
    if (emExecucao) return;
    if (!forcar && devePausarAgora()) return;
    if (typeof API_URL_INTER === "undefined" || !API_URL_INTER) return;

    emExecucao = true;
    try {
      const logado = typeof BigHugAuth !== "undefined" && BigHugAuth.isLogado();
      let res = null;

      if (logado) {
        const resp = await fetch(API_URL_INTER, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "presencaHeartbeat",
            userToken: BigHugAuth.getToken()
          })
        });
        res = JSON.parse(await resp.text());
      } else {
        const resp = await fetch(`${API_URL_INTER}?action=presencaListarOnline&t=${Date.now()}`);
        res = await resp.json();
      }

      if (res && res.sucesso && Array.isArray(res.usuarios)) {
        usuariosOnline = res.usuarios;
        renderizarBarraCompacta();
        renderizarModalLista();
      }
    } catch (e) {
      // Silencioso para não incomodar o usuário em caso de oscilação de rede
    } finally {
      emExecucao = false;
    }
  }

  function renderizarBarraCompacta() {
    const btn = document.getElementById("presencaBarraCompacta");
    if (!btn) return;

    const total = usuariosOnline.length;
    if (total === 0) {
      btn.classList.add("hidden");
      return;
    }

    btn.classList.remove("hidden");
    const maxAvatares = 4;
    const visiveis = usuariosOnline.slice(0, maxAvatares);
    const extras = total - visiveis.length;

    const avataresHtml = visiveis.map(u => `
      <span class="pres-avatar-mini" title="${escaparHtml(u.nome)} (@${escaparHtml(u.handleOficial)})">
        ${u.avatarUrl
          ? `<img src="${escaparHtml(u.avatarUrl)}" alt="${escaparHtml(u.nome)}" loading="lazy">`
          : `<span>${escaparHtml(obterIniciais(u.nome))}</span>`}
      </span>`).join("");

    const extraHtml = extras > 0
      ? `<span class="pres-avatar-extra">+${extras}</span>`
      : ``;

    btn.innerHTML = `
      <span class="pres-dot-live" aria-hidden="true"></span>
      <span class="pres-avatars-stack">${avataresHtml}${extraHtml}</span>
      <span class="pres-count-label tabular-nums">${total} <span class="hidden sm:inline">online</span></span>`;
  }

  function renderizarModalLista() {
    const listaEl = document.getElementById("presencaModalLista");
    const countEl = document.getElementById("presencaModalCount");
    if (!listaEl) return;

    const total = usuariosOnline.length;
    if (countEl) countEl.textContent = String(total);

    if (total === 0) {
      listaEl.innerHTML = `
        <div class="py-8 text-center space-y-1.5">
          <p class="font-display text-sm font-semibold text-soft-ink">Ninguém online no momento</p>
          <p class="text-xs text-soft-muted">Quando outros Minihugs estiverem conectados, eles aparecerão aqui.</p>
        </div>`;
      return;
    }

    listaEl.innerHTML = usuariosOnline.map(u => {
      const uidJs = String(u.userId || "").replace(/'/g, "\\'");
      const handleJs = String(u.handleOficial || "").replace(/'/g, "\\'");
      return `
        <button
          type="button"
          onclick="PresencaOnline.abrirPerfil('${uidJs}', '${handleJs}')"
          class="pres-user-row w-full text-left flex items-center justify-between gap-3 p-2.5 rounded-2xl cursor-pointer">
          <div class="flex items-center gap-3 min-w-0">
            <div class="relative shrink-0">
              <div class="pres-avatar-row">
                ${u.avatarUrl
                  ? `<img src="${escaparHtml(u.avatarUrl)}" alt="${escaparHtml(u.nome)}" loading="lazy">`
                  : `<span>${escaparHtml(obterIniciais(u.nome))}</span>`}
              </div>
              <span class="pres-dot-badge" aria-hidden="true"></span>
            </div>
            <div class="min-w-0">
              <p class="font-display text-sm font-semibold text-soft-ink truncate leading-tight">${escaparHtml(u.nome)}</p>
              <p class="text-[11px] font-bold text-soft-pink-deep truncate">@${escaparHtml(u.handleOficial)}</p>
            </div>
          </div>
          <span class="text-[11px] font-bold text-soft-faint shrink-0">Ver perfil →</span>
        </button>`;
    }).join("");
  }

  function abrirModal() {
    SoundFX.play("click");
    renderizarModalLista();
    abrirModalSuave("modalPessoasOnline");
    sincronizar(true);
  }

  function abrirPerfil(userId, handleOficial) {
    fecharModalSuave("modalPessoasOnline");
    if (typeof PerfilUsuario !== "undefined" && typeof PerfilUsuario.abrirPerfilPublico === "function") {
      PerfilUsuario.abrirPerfilPublico(userId, handleOficial, null);
    }
  }

  function iniciar() {
    if (iniciado) return;
    iniciado = true;

    // Aguarda 1.5s após o carregamento inicial para não competir com a carga principal
    setTimeout(() => sincronizar(true), 1500);

    timerId = setInterval(() => sincronizar(false), INTERVALO_MS);

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) sincronizar(false);
    });
  }

  document.addEventListener("DOMContentLoaded", iniciar);

  return {
    sincronizar,
    abrirModal,
    abrirPerfil
  };
})();
