/* Vitrine Pública: Itens à Venda (Sobras de CEGs + Repasses de Joiners) */
const VendasPublico = (() => {
  let abaAtual = "sobras";
  let filtroTipoVitrine = "todos";
  let buscaVitrine = "";
  let sobrasCache = [];
  let repassesCache = [];
  let carregandoDados = false;

  /* Estado do formulário de anúncio de Repasse de Joiner */
  let cegsPublicas = [];
  let cegsCarregadas = false;
  let filtroTipoCegModal = "todos";
  let buscaCegModal = "";
  let cegSelecionada = null; // { tipo: 'nacional'|'inter', nome: '...' }
  let itensEncontrados = [];
  let itensSelecionados = []; // [{ key, rowIndex, item }]
  let requestIdAtual = "";
  let enviando = false;

  /* Estado do gerenciamento de anúncios próprios na Lojinha */
  let menuVendedorAbertoId = "";
  let acaoVendedorPendente = null; // { id, acao: 'vendido'|'remover', cegNome, item, valor }
  let executandoAcaoVendedor = false;

  const KEY_CACHE_CEGS = "bh_vendas_cegs_cache_v1";

  function escaparHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function limparTextoBusca(str) {
    return String(str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function extrairHandle(texto) {
    const raw = String(texto || "").trim();
    const m = raw.match(/@([A-Za-z0-9._-]+)/);
    if (m && m[1]) return m[1].toLowerCase();
    return raw.toLowerCase().replace(/^@/, "");
  }

  function extrairTokensItens(texto) {
    const raw = String(texto || "").trim();
    if (!raw) return [];
    const temSeparador = /[,;\n]/.test(raw);
    const partes = temSeparador ? raw.split(/[,;\n]+/) : [raw];
    const tokens = [];

    partes.forEach(parte => {
      const p = String(parte || "").trim();
      if (!p) return;

      if (/\s+e\s+/i.test(p)) {
        const sub = p.split(/\s+e\s+/i).map(s => s.trim()).filter(Boolean);
        const todosCodigosCurtos = sub.length > 1 && sub.every(s => /^#?\d+[a-z]?$/i.test(s));
        if (temSeparador || todosCodigosCurtos) {
          sub.forEach(s => { if (!tokens.includes(s)) tokens.push(s); });
          return;
        }
      }

      if (!tokens.includes(p)) tokens.push(p);
    });

    return tokens.length > 0 ? tokens : [raw];
  }

  function gerarLinkWhatsapp(numero, mensagem) {
    let dig = String(numero || "").replace(/\D/g, "");
    if (!dig) return "";
    if (dig.length <= 11 && !dig.startsWith("55")) dig = "55" + dig;
    const texto = mensagem ? `?text=${encodeURIComponent(mensagem)}` : "";
    return `https://wa.me/${dig}${texto}`;
  }

  function anexarMensagemWhatsappUrl(baseUrl, mensagem) {
    const url = String(baseUrl || "").trim();
    if (!/^https:\/\/wa\.me\/\d{10,15}$/.test(url)) return "";
    return mensagem ? `${url}?text=${encodeURIComponent(mensagem)}` : url;
  }

  function obterIniciais(nome) {
    const partes = String(nome || "BH").trim().split(/\s+/).filter(Boolean);
    if (partes.length === 0) return "BH";
    if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
    return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
  }

  function formatarWhatsappInput(input) {
    if (!input) return;
    let d = String(input.value || "").replace(/\D/g, "").slice(0, 11);
    if (d.length > 6) {
      input.value = `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
    } else if (d.length > 2) {
      input.value = `(${d.slice(0, 2)}) ${d.slice(2)}`;
    } else if (d.length > 0) {
      input.value = `(${d}`;
    } else {
      input.value = "";
    }
  }

  function gerarUuidSimples() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
    return "rj-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
  }

  /* ==========================================
     INICIALIZAÇÃO & CARREGAMENTO DA VITRINE
     ========================================== */
  async function inicializar() {
    atualizarAbasUI();
    atualizarFiltrosVitrineUI();
    await carregarVitrine();
  }

  async function carregarVitrine(silencioso = false) {
    if (carregandoDados) return;
    carregandoDados = true;

    const container = document.getElementById("listaItensVenda");
    if (container && !silencioso) {
      container.innerHTML = `
        <div class="col-span-full bg-white rounded-[28px] border border-soft-border shadow-card p-10 text-center space-y-3">
          <div class="inline-flex items-center gap-1.5">
            <span class="loader-dot w-2 h-2 rounded-full bg-soft-lilac" style="animation-delay: 0ms;"></span>
            <span class="loader-dot w-2 h-2 rounded-full bg-soft-pink" style="animation-delay: 140ms;"></span>
            <span class="loader-dot w-2 h-2 rounded-full bg-soft-blue" style="animation-delay: 280ms;"></span>
          </div>
          <p class="text-xs font-semibold text-soft-muted">Carregando itens da lojinha BigHug...</p>
        </div>`;
    }

    try {
      const [resSobras, resRepasses] = await Promise.all([
        fetch(`${API_URL_INTER}?action=listarSobrasPublicas&t=${Date.now()}`)
          .then(r => r.json())
          .catch(() => ({ sobras: [] })),
        (typeof BigHugAuth !== "undefined" && BigHugAuth.isLogado() && BigHugAuth.getToken()
          ? fetch(API_URL_INTER, {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({
                action: "listarRepassesJoinersPublicos",
                userToken: BigHugAuth.getToken()
              })
            }).then(r => r.json()).catch(() => ({ anuncios: [] }))
          : fetch(`${API_URL_INTER}?action=listarRepassesJoinersPublicos&t=${Date.now()}`)
              .then(r => r.json())
              .catch(() => ({ anuncios: [] })))
      ]);

      sobrasCache = Array.isArray(resSobras?.sobras) ? resSobras.sobras : [];
      repassesCache = Array.isArray(resRepasses?.anuncios) ? resRepasses.anuncios : [];

      atualizarContadoresAbas();
      renderizarVitrine();
    } catch (err) {
      console.error(err);
      if (container) {
        container.innerHTML = `
          <div class="col-span-full bg-white rounded-[28px] border border-soft-pink-border shadow-card p-8 text-center space-y-2">
            <p class="font-display text-base font-semibold text-soft-pink-deep">Não foi possível carregar os itens agora</p>
            <p class="text-xs text-soft-muted">Tente atualizar novamente em alguns instantes.</p>
          </div>`;
      }
    } finally {
      carregandoDados = false;
    }
  }

  function atualizarContadoresAbas() {
    const cSobras = document.getElementById("vendasCountSobras");
    const cRep = document.getElementById("vendasCountRepasses");
    if (cSobras) cSobras.textContent = sobrasCache.length;
    if (cRep) cRep.textContent = repassesCache.length;
  }

  function trocarAba(novaAba) {
    if (abaAtual === novaAba) return;
    SoundFX.play("filter");
    abaAtual = novaAba === "repasses" ? "repasses" : "sobras";
    atualizarAbasUI();
    renderizarVitrine();
  }

  function atualizarAbasUI() {
    const tabSobras = document.getElementById("vendas-tab-sobras");
    const tabRep = document.getElementById("vendas-tab-repasses");
    const bannerRep = document.getElementById("vendasBannerAnunciarRepasse");

    const ehSobras = abaAtual === "sobras";
    if (tabSobras) {
      tabSobras.className = ehSobras
        ? "vendas-tab-btn is-active flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl font-display text-sm font-semibold bg-soft-lilac text-white shadow-[0_6px_18px_-6px_rgba(158,122,232,0.55)] cursor-pointer"
        : "vendas-tab-btn flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl font-display text-sm font-semibold bg-soft-bg hover:bg-soft-lilac-soft text-soft-muted hover:text-soft-lilac-deep border border-soft-border cursor-pointer";
    }
    if (tabRep) {
      tabRep.className = !ehSobras
        ? "vendas-tab-btn is-active flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl font-display text-sm font-semibold bg-soft-pink text-white shadow-soft-btn cursor-pointer"
        : "vendas-tab-btn flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl font-display text-sm font-semibold bg-soft-bg hover:bg-soft-pink-soft text-soft-muted hover:text-soft-pink-deep border border-soft-border cursor-pointer";
    }
    if (bannerRep) {
      bannerRep.classList.toggle("hidden", ehSobras);
    }
  }

  function filtrarTipo(tipo) {
    SoundFX.play("filter");
    filtroTipoVitrine = tipo;
    atualizarFiltrosVitrineUI();
    renderizarVitrine();
  }

  function atualizarBusca(valor) {
    buscaVitrine = String(valor || "");
    renderizarVitrine();
  }

  function atualizarFiltrosVitrineUI() {
    ["todos", "nacional", "inter"].forEach(t => {
      const btn = document.getElementById(`vendasFiltro-${t}`);
      if (!btn) return;
      const ativo = filtroTipoVitrine === t;
      btn.className = ativo
        ? "text-xs font-bold px-3.5 py-1.5 rounded-full bg-soft-ink text-white cursor-pointer transition-colors"
        : "text-xs font-bold px-3.5 py-1.5 rounded-full bg-soft-bg hover:bg-soft-pink-soft text-soft-muted hover:text-soft-pink-deep border border-soft-border cursor-pointer transition-colors";
    });
  }

  function abrirFotoCard(tipoAba, idx, imgEl) {
    const base = tipoAba === "sobras" ? sobrasCache : repassesCache;
    const filtrados = aplicarFiltrosLista(base);
    const listaLightbox = filtrados.map(it => ({
      url: it.fotoUrl,
      nome: `${it.cegNome}${it.descricao || it.item ? " — " + (it.descricao || it.item) : ""}${it.valor ? " (" + it.valor + ")" : ""}`
    }));
    if (typeof abrirLightbox === "function" && listaLightbox[idx]) {
      abrirLightbox(listaLightbox, idx, imgEl);
    }
  }

  function abrirPerfilAnunciante(idx) {
    const filtrados = aplicarFiltrosLista(repassesCache);
    const anuncio = filtrados[idx];
    if (!anuncio || !anuncio.temPerfilPublico) return;
    if (typeof PerfilUsuario !== "undefined" && typeof PerfilUsuario.abrirPerfilPublico === "function") {
      PerfilUsuario.abrirPerfilPublico(anuncio.userId, anuncio.anuncianteHandle, anuncio);
    }
  }

  function aplicarFiltrosLista(lista) {
    const termo = limparTextoBusca(buscaVitrine.trim());
    return lista.filter(item => {
      if (filtroTipoVitrine !== "todos" && item.cegTipo !== filtroTipoVitrine) return false;
      if (termo) {
        const textoAlvo = limparTextoBusca(`${item.cegNome} ${item.descricao || ""} ${item.item || ""} ${item.valor || ""} ${item.anuncianteNome || ""} ${item.anuncianteHandle || ""}`);
        if (!textoAlvo.includes(termo)) return false;
      }
      return true;
    });
  }

  function renderizarVitrine() {
    const container = document.getElementById("listaItensVenda");
    if (!container) return;

    const ehSobras = abaAtual === "sobras";
    container.className = ehSobras
      ? "grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4"
      : "grid grid-cols-1 md:grid-cols-2 gap-4";

    const base = ehSobras ? sobrasCache : repassesCache;
    const filtrados = aplicarFiltrosLista(base);

    if (filtrados.length === 0) {
      const msgVazio = base.length === 0
        ? (ehSobras
            ? "Ainda não temos sobras de CEGs disponíveis no momento. Volte em breve!"
            : "Nenhum repasse de joiner publicado no momento. Quer anunciar um item quitado?")
        : "Nenhum anúncio encontrado com os filtros selecionados.";

      container.innerHTML = `
        <div class="col-span-full ceg-card-enter bg-white rounded-[28px] border border-soft-border shadow-card p-10 text-center space-y-3" style="--delay: 0ms;">
          <div class="w-14 h-14 rounded-2xl ${ehSobras ? "bg-soft-lilac-soft border-soft-lilac-border" : "bg-soft-pink-soft border-soft-pink-border"} border flex items-center justify-center mx-auto">
            <svg class="w-7 h-7" viewBox="0 0 28 28" fill="none">
              <path d="M14 4.5L16.7 11L23.6 11.7L18.4 16.3L19.9 23.1L14 19.5L8.1 23.1L9.6 16.3L4.4 11.7L11.3 11L14 4.5Z" fill="#FFF2CC" stroke="#7A4E63" stroke-width="1.5" stroke-linejoin="round"/>
            </svg>
          </div>
          <h3 class="font-display text-lg font-semibold text-soft-ink">${ehSobras ? "Nenhuma sobra disponível" : "Nenhum repasse anunciado"}</h3>
          <p class="text-xs text-soft-muted max-w-md mx-auto leading-relaxed">${msgVazio}</p>
          ${!ehSobras ? `
            <div class="pt-1">
              <button type="button" data-ripple onclick="VendasPublico.abrirModalAnunciar()" class="btn-interactive btn-sheen bg-soft-pink hover:bg-soft-pink-hover text-white font-display text-xs font-medium px-5 py-2.5 rounded-full shadow-soft-btn cursor-pointer">
                Anunciar meu repasse
              </button>
            </div>` : ``}
        </div>`;
      return;
    }

    if (ehSobras) {
      container.innerHTML = filtrados.map((anuncio, idx) => {
        const ehInter = anuncio.cegTipo === "inter";
        const badgeTipo = ehInter
          ? `<span class="text-[9px] sm:text-[10px] font-bold text-soft-lilac-deep bg-soft-lilac-soft border border-soft-lilac-border px-2 sm:px-2.5 py-0.5 rounded-full shrink-0">Inter</span>`
          : `<span class="text-[9px] sm:text-[10px] font-bold text-soft-blue-deep bg-soft-blue-soft border border-soft-blue-border px-2 sm:px-2.5 py-0.5 rounded-full shrink-0">Nacional</span>`;

        const badgeCategoria = `<span class="text-[9px] sm:text-[10px] font-bold text-soft-lilac-deep bg-white/90 border border-soft-lilac-border px-2 sm:px-2.5 py-0.5 rounded-full shadow-2xs truncate max-w-full">Sobra BigHug</span>`;
        const subtitulo = anuncio.descricao || "";
        const msgWpp = `Olá! Tenho interesse na sobra da CEG "${anuncio.cegNome}"${subtitulo ? ` (${subtitulo})` : ""} no valor de ${anuncio.valor} anunciada na lojinha da BigHug!`;
        const linkWpp = gerarLinkWhatsapp(anuncio.whatsapp, msgWpp);
        const atraso = Math.min(idx * 55, 330);

        return `
          <article class="vendas-card ceg-card-enter bg-white rounded-2xl sm:rounded-[26px] border border-soft-border shadow-card overflow-hidden flex flex-col min-w-0" style="--delay: ${atraso}ms;">
            <div class="relative aspect-[3/4] sm:aspect-[2/3] w-full bg-soft-bg/80 p-1.5 sm:p-2.5 overflow-hidden group flex items-center justify-center">
              <button
                type="button"
                onclick="VendasPublico.abrirFotoCard('sobras', ${idx}, this.querySelector('img'))"
                aria-label="Ampliar foto do item"
                class="w-full h-full flex items-center justify-center cursor-zoom-in">
                <img
                  src="${escaparHtml(anuncio.fotoUrl)}"
                  alt="${escaparHtml(subtitulo || anuncio.cegNome)}"
                  loading="lazy"
                  class="max-w-full max-h-full w-auto h-auto object-contain rounded-xl sm:rounded-2xl shadow-xs transition-transform duration-500 group-hover:scale-[1.03]">
              </button>
              <div class="absolute top-2 left-2 sm:top-3 sm:left-3 max-w-[calc(100%-1rem)] flex items-center gap-1.5 pointer-events-none">
                ${badgeCategoria}
              </div>
              <div class="absolute bottom-2 right-2 sm:bottom-3 sm:right-3 max-w-[calc(100%-1rem)] pointer-events-none">
                <span class="vendas-price-pill inline-block max-w-full truncate font-display text-xs sm:text-base font-semibold text-soft-ink bg-white/95 border border-soft-pink-border px-2.5 sm:px-3.5 py-0.5 sm:py-1 rounded-full shadow-card tabular-nums">
                  ${escaparHtml(anuncio.valor)}
                </span>
              </div>
            </div>

            <div class="p-2.5 sm:p-5 flex-1 flex flex-col justify-between gap-2.5 sm:gap-3.5 min-w-0">
              <div class="space-y-1.5 sm:space-y-2 min-w-0">
                <div class="flex items-center justify-between gap-1 sm:gap-2 flex-wrap">
                  ${badgeTipo}
                  <span class="text-[10px] sm:text-[11px] font-bold text-soft-pink-deep font-display tabular-nums truncate">${escaparHtml(anuncio.valor)}</span>
                </div>

                <div class="min-w-0">
                  <p class="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-soft-faint">CEG</p>
                  <h3 class="font-display text-[13px] sm:text-base font-semibold text-soft-ink leading-tight sm:leading-snug line-clamp-2 break-words" title="${escaparHtml(anuncio.cegNome)}">
                    ${escaparHtml(anuncio.cegNome)}
                  </h3>
                </div>

                ${subtitulo ? `
                  <div class="bg-soft-bg border border-soft-divider rounded-xl sm:rounded-2xl px-2 sm:px-3 py-1.5 sm:py-2 min-w-0">
                    <p class="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-soft-faint">Item / Descrição</p>
                    <p class="text-[11px] sm:text-xs font-bold text-soft-ink leading-snug sm:leading-relaxed mt-0.5 break-words">${escaparHtml(subtitulo)}</p>
                  </div>` : ``}
              </div>

              <div class="pt-1.5 sm:pt-2 border-t border-soft-divider">
                <a
                  href="${linkWpp}"
                  target="_blank"
                  rel="noopener noreferrer"
                  data-ripple
                  onclick="SoundFX.play('click')"
                  class="btn-interactive btn-sheen w-full inline-flex items-center justify-center gap-1.5 sm:gap-2 bg-soft-mint hover:bg-soft-mint-deep text-white font-display font-medium text-[11px] sm:text-sm leading-tight text-center py-2 sm:py-2.5 px-2 sm:px-4 rounded-xl sm:rounded-2xl shadow-[0_6px_16px_-6px_rgba(66,186,143,0.5)]">
                  <svg class="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" viewBox="0 0 24 24" fill="none">
                    <path d="M19.5 11.5C19.5 15.4 16.1 18.6 12 18.6C10.8 18.6 9.6 18.3 8.6 17.8L4.5 19L5.6 15.4C4.9 14.3 4.5 12.9 4.5 11.5C4.5 7.6 7.9 4.4 12 4.4C16.1 4.4 19.5 7.6 19.5 11.5Z" fill="#FFFFFF" fill-opacity="0.22" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
                    <circle cx="9.5" cy="11.5" r="0.9" fill="currentColor"/>
                    <circle cx="12" cy="11.5" r="0.9" fill="currentColor"/>
                    <circle cx="14.5" cy="11.5" r="0.9" fill="currentColor"/>
                  </svg>
                  <span>Chamar no WhatsApp</span>
                </a>
              </div>
            </div>
          </article>`;
      }).join("");
      return;
    }

    /* ==========================================
       VITRINE UPGRADE: REPASSES DE JOINERS (CARDS HORIZONTAIS + VER PERFIL)
       ========================================== */
    container.innerHTML = filtrados.map((anuncio, idx) => {
      const ehInter = anuncio.cegTipo === "inter";
      const badgeTipo = ehInter
        ? `<span class="text-[10px] font-bold text-soft-lilac-deep bg-soft-lilac-soft border border-soft-lilac-border px-2.5 py-0.5 rounded-full shrink-0">Inter</span>`
        : `<span class="text-[10px] font-bold text-soft-blue-deep bg-soft-blue-soft border border-soft-blue-border px-2.5 py-0.5 rounded-full shrink-0">Nacional</span>`;

      const avatarHtml = anuncio.anuncianteAvatarUrl
        ? `<img src="${escaparHtml(anuncio.anuncianteAvatarUrl)}" alt="${escaparHtml(anuncio.anuncianteNome)}" class="w-8 h-8 rounded-full object-cover border border-soft-pink-border shrink-0">`
        : `<span class="w-8 h-8 rounded-full bg-soft-pink-soft border border-soft-pink-border text-soft-pink-deep font-display text-[11px] font-semibold inline-flex items-center justify-center shrink-0">${escaparHtml(obterIniciais(anuncio.anuncianteNome))}</span>`;

      const atraso = Math.min(idx * 55, 330);
      const msgFallback = `Olá! Tenho interesse no repasse do item "${anuncio.item}" da CEG "${anuncio.cegNome}"${anuncio.valor ? ` (${anuncio.valor})` : ""} anunciado na lojinha da BigHug!`;
      const linkFallback = !anuncio.temPerfilPublico ? anexarMensagemWhatsappUrl(anuncio.contatoWhatsappUrl, msgFallback) : "";

      const botaoAcao = anuncio.temPerfilPublico
        ? `<button
            type="button"
            data-ripple
            onclick="VendasPublico.abrirPerfilAnunciante(${idx})"
            class="btn-interactive btn-sheen w-full sm:w-auto inline-flex items-center justify-center gap-1.5 bg-soft-pink hover:bg-soft-pink-hover text-white font-display font-medium text-xs px-4 py-2 rounded-full shadow-soft-btn cursor-pointer shrink-0">
            <span>Ver perfil</span>
            <svg class="w-3.5 h-3.5" viewBox="0 0 20 20" fill="none"><path d="M5 10H15M15 10L10.5 5.5M15 10L10.5 14.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>`
        : (linkFallback
          ? `<a
              href="${linkFallback}"
              target="_blank"
              rel="noopener noreferrer"
              data-ripple
              onclick="SoundFX.play('click')"
              class="btn-interactive w-full sm:w-auto inline-flex items-center justify-center gap-1.5 bg-soft-mint hover:bg-soft-mint-deep text-white font-display font-medium text-xs px-4 py-2 rounded-full shrink-0">
              <span>Contato</span>
            </a>`
          : `<span class="text-[11px] font-semibold text-soft-faint">Perfil indisponível</span>`);

      return `
        <article class="rj-modern-card ceg-card-enter bg-white rounded-[26px] border border-soft-border shadow-card overflow-hidden flex flex-col sm:flex-row min-w-0" style="--delay: ${atraso}ms;">
          <!-- Foto do item -->
          <div class="relative sm:w-40 md:w-44 shrink-0 bg-soft-bg/80 p-2.5 flex items-center justify-center group">
            ${anuncio.fotoUrl ? `
              <button
                type="button"
                onclick="VendasPublico.abrirFotoCard('repasses', ${idx}, this.querySelector('img'))"
                aria-label="Ampliar foto do item"
                class="w-full h-44 sm:h-full min-h-[150px] flex items-center justify-center cursor-zoom-in overflow-hidden rounded-2xl">
                <img
                  src="${escaparHtml(anuncio.fotoUrl)}"
                  alt="${escaparHtml(anuncio.item || anuncio.cegNome)}"
                  loading="lazy"
                  class="max-w-full max-h-full w-auto h-auto object-contain rounded-2xl transition-transform duration-500 group-hover:scale-[1.04]">
              </button>` : `
              <div class="w-full h-36 sm:h-full min-h-[140px] rounded-2xl bg-soft-pink-soft/60 border border-soft-pink-border flex items-center justify-center text-xs font-bold text-soft-pink-deep">
                Sem foto
              </div>`}
          </div>

          <!-- Conteúdo do anúncio -->
          <div class="p-4 flex-1 flex flex-col justify-between gap-3 min-w-0">
            <div class="space-y-2 min-w-0">
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-1.5 flex-wrap min-w-0">
                  ${badgeTipo}
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  ${anuncio.valor ? `<span class="font-display text-base font-semibold text-soft-pink-deep tabular-nums">${escaparHtml(anuncio.valor)}</span>` : ``}
                  ${anuncio.ehMeuAnuncio ? `
                    <div class="relative rj-vendedor-menu-wrap">
                      <button
                        type="button"
                        onclick="VendasPublico.alternarMenuVendedor('${escaparHtml(anuncio.id)}', event)"
                        aria-label="Gerenciar meu anúncio"
                        aria-haspopup="menu"
                        aria-expanded="${menuVendedorAbertoId === anuncio.id ? "true" : "false"}"
                        title="Gerenciar meu anúncio"
                        class="w-7 h-7 rounded-full bg-soft-bg hover:bg-soft-pink-soft text-soft-muted hover:text-soft-pink-deep border border-soft-border hover:border-soft-pink-border inline-flex items-center justify-center cursor-pointer transition-colors">
                        <svg class="w-4 h-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                          <circle cx="10" cy="4.5" r="1.5"/>
                          <circle cx="10" cy="10" r="1.5"/>
                          <circle cx="10" cy="15.5" r="1.5"/>
                        </svg>
                      </button>
                      <div
                        data-rj-menu-id="${escaparHtml(anuncio.id)}"
                        role="menu"
                        class="${menuVendedorAbertoId === anuncio.id ? "" : "hidden"} absolute right-0 top-8 z-30 w-44 bg-white rounded-2xl border border-soft-border shadow-modal p-1.5 space-y-1">
                        <button
                          type="button"
                          role="menuitem"
                          onclick="VendasPublico.abrirConfirmacaoVendedor('${escaparHtml(anuncio.id)}', 'vendido', event)"
                          class="w-full text-left px-3 py-2 rounded-xl text-xs font-bold text-soft-mint-deep hover:bg-soft-mint-soft flex items-center gap-2 cursor-pointer transition-colors">
                          <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.8"/><path d="M7 10.2L9.2 12.4L13.4 7.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
                          <span>Marcar como vendido</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onclick="VendasPublico.abrirConfirmacaoVendedor('${escaparHtml(anuncio.id)}', 'remover', event)"
                          class="w-full text-left px-3 py-2 rounded-xl text-xs font-bold text-soft-pink-deep hover:bg-soft-pink-soft flex items-center gap-2 cursor-pointer transition-colors">
                          <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 20 20" fill="none"><path d="M4.5 6H15.5M8 6V4.5C8 4 8.4 3.5 9 3.5H11C11.6 3.5 12 4 12 4.5V6M6 6L6.7 15.2C6.8 16 7.4 16.5 8.2 16.5H11.8C12.6 16.5 13.2 16 13.3 15.2L14 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
                          <span>Remover anúncio</span>
                        </button>
                      </div>
                    </div>` : ``}
                </div>
              </div>

              <div class="min-w-0 space-y-1">
                <h3 class="font-display text-[15px] sm:text-base font-semibold text-soft-ink leading-snug break-words" title="${escaparHtml(anuncio.cegNome)}">
                  ${escaparHtml(anuncio.cegNome || "CEG")}
                </h3>
                ${anuncio.item ? `<p class="text-xs sm:text-[13px] font-bold text-soft-muted leading-snug break-words">Item: <span class="text-soft-ink">${escaparHtml(anuncio.item)}</span></p>` : ``}
                ${anuncio.descricao ? `<p class="text-xs font-medium text-soft-faint leading-relaxed break-words">${escaparHtml(anuncio.descricao)}</p>` : ``}
              </div>
            </div>

            <!-- Anunciante + Botão Ver perfil -->
            <div class="pt-3 border-t border-soft-divider flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div class="flex items-center gap-2.5 min-w-0">
                ${avatarHtml}
                <div class="min-w-0">
                  <p class="text-xs font-bold text-soft-ink truncate leading-tight">${escaparHtml(anuncio.anuncianteNome || "Minihug")}</p>
                  ${anuncio.anuncianteHandle ? `<p class="text-[11px] font-semibold text-soft-pink-deep truncate">@${escaparHtml(anuncio.anuncianteHandle)}</p>` : ``}
                </div>
              </div>
              ${botaoAcao}
            </div>
          </div>
        </article>`;
    }).join("");
  }

  /* ==========================================
     MODAL: ANUNCIAR REPASSE DE JOINER (AUTENTICADO)
     ========================================== */
  async function abrirModalAnunciar() {
    SoundFX.play("click");
    if (typeof BigHugAuth === "undefined" || !BigHugAuth.isLogado()) {
      mostrarToast("Faça login na sua conta para anunciar um item.", "aviso");
      BigHugAuth?.abrirModalLogin();
      return;
    }

    resetarFormularioAnuncio();
    preencherIdentidadeLogadaModal();
    abrirModalSuave("modalAnunciarRepasse");

    if (!cegsCarregadas) {
      await carregarCegsParaModal();
    } else {
      renderizarGridCegsModal();
    }
  }

  function preencherIdentidadeLogadaModal() {
    const conta = typeof BigHugAuth !== "undefined" ? BigHugAuth.getConta() : null;
    const nomeEl = document.getElementById("rjContaNome");
    const handleEl = document.getElementById("rjContaHandle");
    if (nomeEl) nomeEl.textContent = conta?.nome || "Minihug";
    if (handleEl) handleEl.textContent = conta?.handleOficial ? `@${conta.handleOficial}` : "";
  }

  function fecharModalAnunciar() {
    fecharModalSuave("modalAnunciarRepasse");
  }

  function resetarFormularioAnuncio() {
    requestIdAtual = gerarUuidSimples();
    cegSelecionada = null;
    itensEncontrados = [];
    itensSelecionados = [];
    filtroTipoCegModal = "todos";
    buscaCegModal = "";

    const form = document.getElementById("rjFormAnuncio");
    const sucesso = document.getElementById("rjSucessoBox");
    const alerta = document.getElementById("rjAlertaErro");
    const buscaEl = document.getElementById("rjCegBusca");

    if (form) {
      form.reset();
      form.classList.remove("hidden");
    }
    if (sucesso) sucesso.classList.add("hidden");
    if (alerta) alerta.classList.add("hidden");
    if (buscaEl) buscaEl.value = "";

    preencherIdentidadeLogadaModal();
    atualizarFiltrosCegModalUI();
    atualizarBadgeCegModal();
    renderizarListaItensModal();
  }

  async function carregarCegsParaModal() {
    const grid = document.getElementById("rjCegGrid");

    try {
      const cachedRaw = sessionStorage.getItem(KEY_CACHE_CEGS);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw);
        if (parsed && Array.isArray(parsed.cegs) && (Date.now() - parsed.ts) < 5 * 60 * 1000) {
          cegsPublicas = parsed.cegs;
          cegsCarregadas = true;
          renderizarGridCegsModal();
          return;
        }
      }
    } catch (e) {}

    if (grid) {
      grid.innerHTML = `<div class="col-span-full py-6 text-center text-xs font-semibold text-soft-muted">Carregando CEGs das planilhas...</div>`;
    }

    try {
      const [resNac, resInter] = await Promise.all([
        fetch(`${API_URL_NACIONAL}?action=listarCegsPublicas`)
          .then(r => r.json())
          .catch(() => ({ cegs: [] })),
        fetch(`${API_URL_INTER}?action=listarCegsPublicas`)
          .then(r => r.json())
          .catch(() => ({ cegs: [] }))
      ]);

      const listaNac = (resNac.cegs || []).map(nome => ({ tipo: "nacional", nome }));
      const listaInter = (resInter.cegs || []).map(nome => ({ tipo: "inter", nome }));
      cegsPublicas = [...listaNac, ...listaInter].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
      cegsCarregadas = true;
      try {
        sessionStorage.setItem(KEY_CACHE_CEGS, JSON.stringify({ ts: Date.now(), cegs: cegsPublicas }));
      } catch (e) {}
      renderizarGridCegsModal();
    } catch (err) {
      if (grid) {
        grid.innerHTML = `<div class="col-span-full py-6 text-center text-xs font-bold text-soft-pink-deep">Não foi possível carregar as CEGs agora.</div>`;
      }
    }
  }

  function filtrarTipoCegModal(tipo) {
    SoundFX.play("filter");
    filtroTipoCegModal = tipo;
    atualizarFiltrosCegModalUI();
    renderizarGridCegsModal();
  }

  function atualizarBuscaCegModal(valor) {
    buscaCegModal = String(valor || "");
    renderizarGridCegsModal();
  }

  function atualizarFiltrosCegModalUI() {
    ["todos", "nacional", "inter"].forEach(t => {
      const b = document.getElementById(`rjCegFiltro-${t}`);
      if (!b) return;
      const ativo = filtroTipoCegModal === t;
      b.className = ativo
        ? "text-[11px] font-bold px-3 py-1 rounded-full bg-soft-pink text-white shadow-soft-btn cursor-pointer"
        : "text-[11px] font-bold px-3 py-1 rounded-full bg-soft-bg text-soft-muted hover:bg-soft-pink-soft border border-soft-border cursor-pointer";
    });
  }

  function renderizarGridCegsModal() {
    const grid = document.getElementById("rjCegGrid");
    if (!grid) return;

    const termo = limparTextoBusca(buscaCegModal.trim());
    const filtradas = cegsPublicas.filter(c => {
      if (filtroTipoCegModal !== "todos" && c.tipo !== filtroTipoCegModal) return false;
      if (termo && !limparTextoBusca(c.nome).includes(termo)) return false;
      return true;
    });

    if (filtradas.length === 0) {
      grid.innerHTML = `<div class="col-span-full py-6 text-center text-xs text-soft-muted">Nenhuma CEG encontrada.</div>`;
      return;
    }

    grid.innerHTML = filtradas.map(c => {
      const selecionada = cegSelecionada && cegSelecionada.tipo === c.tipo && cegSelecionada.nome === c.nome;
      const ehInter = c.tipo === "inter";
      const badge = ehInter
        ? `<span class="text-[9px] font-bold text-soft-lilac-deep bg-soft-lilac-soft px-1.5 py-0.5 rounded-full">Inter</span>`
        : `<span class="text-[9px] font-bold text-soft-blue-deep bg-soft-blue-soft px-1.5 py-0.5 rounded-full">Nacional</span>`;
      const nomeEsc = c.nome.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

      return `
        <button
          type="button"
          onclick="VendasPublico.selecionarCegModal('${c.tipo}', '${nomeEsc}')"
          class="rep-ceg-card text-left p-2.5 rounded-2xl border cursor-pointer flex flex-col gap-1.5 ${
            selecionada
              ? "bg-soft-pink-soft border-soft-pink ring-2 ring-soft-pink-pastel/60 shadow-card"
              : "bg-soft-bg/70 hover:bg-white border-soft-border hover:border-soft-pink-border"
          }">
          <div class="flex items-center justify-between gap-1">
            ${badge}
            ${selecionada ? `<span class="text-[10px] font-bold text-soft-pink-deep">✓</span>` : ``}
          </div>
          <span class="text-[11px] font-bold text-soft-ink leading-snug line-clamp-2" title="${escaparHtml(c.nome)}">${escaparHtml(c.nome)}</span>
        </button>`;
    }).join("");
  }

  function atualizarBadgeCegModal() {
    const badge = document.getElementById("rjCegSelecionadaBadge");
    if (!badge) return;
    if (!cegSelecionada) {
      badge.innerHTML = `<span class="text-soft-faint">Nenhuma CEG selecionada ainda</span>`;
      return;
    }
    const tag = cegSelecionada.tipo === "inter" ? "Internacional" : "Nacional";
    badge.innerHTML = `
      <span class="text-soft-muted">CEG selecionada:</span>
      <strong class="text-soft-pink-deep ml-1">${escaparHtml(cegSelecionada.nome)}</strong>
      <span class="text-[10px] font-bold text-soft-muted ml-1">(${tag})</span>`;
  }

  async function selecionarCegModal(tipo, nome) {
    SoundFX.play("click");
    cegSelecionada = { tipo, nome };
    itensSelecionados = [];
    itensEncontrados = [];
    atualizarBadgeCegModal();
    renderizarGridCegsModal();
    esconderAlertaErro();
    await buscarItensNaPlanilha();
  }

  async function buscarItensNaPlanilha() {
    esconderAlertaErro();
    const conta = typeof BigHugAuth !== "undefined" ? BigHugAuth.getConta() : null;
    const handle = extrairHandle(conta?.handleOficial || "");
    const box = document.getElementById("rjListaItensPlanilha");

    if (!handle || handle.length < 2) {
      SoundFX.play("error");
      mostrarToast("Faça login para carregar seus itens.", "aviso");
      return;
    }

    if (!cegSelecionada) {
      SoundFX.play("error");
      mostrarToast("Selecione uma CEG primeiro.", "aviso");
      return;
    }

    SoundFX.play("click");
    itensSelecionados = [];
    itensEncontrados = [];
    if (box) {
      box.innerHTML = `<div class="py-5 text-center text-xs font-semibold text-soft-muted">Consultando seus itens em <strong>${escaparHtml(cegSelecionada.nome)}</strong>...</div>`;
    }

    try {
      const apiUrl = cegSelecionada.tipo === "inter" ? API_URL_INTER : API_URL_NACIONAL;
      const url = `${apiUrl}?action=listarItensJoinerCeg&ceg=${encodeURIComponent(cegSelecionada.nome)}&user=${encodeURIComponent(handle)}&t=${Date.now()}`;
      const res = await fetch(url).then(r => r.json());

      if (!res || !res.sucesso) {
        renderizarListaItensModal(escaparHtml(res?.erro || "Não foi possível consultar os itens nesta CEG."));
        return;
      }

      itensEncontrados = Array.isArray(res.itens) ? res.itens : [];
      if (itensEncontrados.length === 0) {
        renderizarListaItensModal(`Nenhum item encontrado para <strong>@${escaparHtml(handle)}</strong> na CEG <strong>${escaparHtml(cegSelecionada.nome)}</strong>.`);
        return;
      }

      renderizarListaItensModal();
    } catch (err) {
      renderizarListaItensModal("Erro ao consultar a planilha. Tente novamente.");
    }
  }

  function alternarItemModal(rowIndex, itemTexto) {
    SoundFX.play("click");
    esconderAlertaErro();
    const r = Number(rowIndex);
    const it = String(itemTexto || "").trim();
    const key = `${r}::${it}`;
    const idx = itensSelecionados.findIndex(x => x.key === key);

    if (idx !== -1) {
      itensSelecionados.splice(idx, 1);
    } else {
      itensSelecionados.push({ key, rowIndex: r, item: it });
    }
    renderizarListaItensModal();
  }

  function limparItensSelecionadosModal() {
    SoundFX.play("click");
    itensSelecionados = [];
    renderizarListaItensModal();
  }

  function renderizarListaItensModal(mensagemVazia = "") {
    const box = document.getElementById("rjListaItensPlanilha");
    if (!box) return;

    if (mensagemVazia) {
      box.innerHTML = `<div class="py-4 px-3 text-center text-xs text-soft-muted leading-relaxed">${mensagemVazia}</div>`;
      return;
    }

    if (itensEncontrados.length === 0) {
      box.innerHTML = `<div class="py-4 px-3 text-center text-xs text-soft-faint">Selecione a CEG acima para carregar automaticamente seus itens desta CEG.</div>`;
      return;
    }

    const selecionadosKeys = new Set(itensSelecionados.map(x => x.key));

    const resumoHtml = itensSelecionados.length > 0 ? `
      <div class="mb-2.5 bg-soft-pink-soft/80 border border-soft-pink-border rounded-2xl px-3.5 py-2 flex items-center justify-between gap-2">
        <p class="text-[11px] text-soft-ink leading-snug">
          <strong class="text-soft-pink-deep">${itensSelecionados.length} ${itensSelecionados.length === 1 ? "item selecionado" : "itens selecionados"}:</strong>
          ${escaparHtml(itensSelecionados.map(x => x.item).join(", "))}
        </p>
        <button type="button" onclick="VendasPublico.limparItensSelecionadosModal()" class="text-[10px] font-bold text-soft-pink-deep underline shrink-0 cursor-pointer">Limpar</button>
      </div>` : ``;

    const gruposHtml = itensEncontrados.map(linha => {
      const tokens = extrairTokensItens(linha.item);
      const ehListaMultipla = tokens.length > 1;

      if (ehListaMultipla) {
        return `
          <div class="bg-soft-bg/75 border border-soft-border rounded-2xl p-3 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <p class="text-[10px] font-bold uppercase tracking-wider text-soft-faint">Linha #${Number(linha.rowIndex)} da planilha • toque para selecionar</p>
              <span class="text-[10px] font-semibold text-soft-muted">${tokens.length} itens</span>
            </div>
            <div class="flex flex-wrap gap-1.5">
              ${tokens.map(tok => {
                const key = `${Number(linha.rowIndex)}::${tok}`;
                const ativo = selecionadosKeys.has(key);
                const tokEsc = tok.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
                return `
                  <button
                    type="button"
                    onclick="VendasPublico.alternarItemModal(${Number(linha.rowIndex)}, '${tokEsc}')"
                    class="px-3 py-1.5 rounded-full text-xs font-bold border transition-all cursor-pointer inline-flex items-center gap-1 ${
                      ativo
                        ? "bg-soft-pink text-white border-soft-pink shadow-soft-btn"
                        : "bg-white hover:bg-soft-pink-soft text-soft-ink border-soft-border hover:border-soft-pink-border"
                    }">
                    <span>${escaparHtml(tok)}</span>
                    ${ativo ? `<span class="text-[10px]">✓</span>` : ``}
                  </button>`;
              }).join("")}
            </div>
          </div>`;
      }

      const tokUnico = tokens[0] || linha.item;
      const key = `${Number(linha.rowIndex)}::${tokUnico}`;
      const ativo = selecionadosKeys.has(key);
      const tokEsc = String(tokUnico).replace(/\\/g, "\\\\").replace(/'/g, "\\'");

      return `
        <button
          type="button"
          onclick="VendasPublico.alternarItemModal(${Number(linha.rowIndex)}, '${tokEsc}')"
          class="w-full text-left px-3.5 py-2.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
            ativo
              ? "bg-soft-pink-soft border-soft-pink ring-2 ring-soft-pink-pastel/60"
              : "bg-soft-bg hover:bg-white border-soft-border hover:border-soft-pink-border"
          }">
          <div class="min-w-0">
            <p class="text-xs font-bold text-soft-ink break-words">${escaparHtml(tokUnico)}</p>
            <p class="text-[10px] text-soft-faint font-semibold mt-0.5">Registro na linha #${Number(linha.rowIndex)} da planilha</p>
          </div>
          <span class="w-5 h-5 rounded-full border flex items-center justify-center text-[11px] font-bold shrink-0 ${
            ativo ? "bg-soft-pink text-white border-soft-pink" : "bg-white border-soft-border text-transparent"
          }">✓</span>
        </button>`;
    }).join("");

    box.innerHTML = `${resumoHtml}<div class="space-y-2">${gruposHtml}</div>`;
  }

  function mostrarAlertaErro(msg, requerAdmin = false) {
    const el = document.getElementById("rjAlertaErro");
    if (!el) return;
    el.innerHTML = `
      <div class="space-y-1">
        <p class="font-bold">${requerAdmin ? "Verificação administrativa necessária" : "Não foi possível enviar o anúncio"}</p>
        <p>${escaparHtml(msg)}</p>
      </div>`;
    el.classList.remove("hidden");
    acionarShake(el);
  }

  function esconderAlertaErro() {
    const el = document.getElementById("rjAlertaErro");
    if (el) el.classList.add("hidden");
  }

  async function enviarFormularioAnuncio(evt) {
    if (evt) evt.preventDefault();
    if (enviando) return;
    esconderAlertaErro();

    if (typeof BigHugAuth === "undefined" || !BigHugAuth.isLogado()) {
      SoundFX.play("error");
      mostrarAlertaErro("Sua sessão expirou. Faça login novamente para anunciar.");
      return;
    }

    const conta = BigHugAuth.getConta();
    const btn = document.getElementById("btnRjEnviar");

    if (!cegSelecionada) {
      SoundFX.play("error");
      mostrarAlertaErro("Selecione a CEG correspondente aos itens.");
      return;
    }

    if (itensSelecionados.length === 0) {
      SoundFX.play("error");
      mostrarAlertaErro("Selecione pelo menos um item real da planilha antes de enviar.");
      return;
    }

    enviando = true;
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Validando pagamento na planilha...";
    }

    try {
      const payloadItens = itensSelecionados.map(x => ({ rowIndex: x.rowIndex, item: x.item }));
      const resp = await fetch(API_URL_INTER, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "registrarRepasseJoiner",
          userToken: BigHugAuth.getToken(),
          cegTipo: cegSelecionada.tipo,
          cegNome: cegSelecionada.nome,
          itens: payloadItens,
          rowIndex: payloadItens[0].rowIndex,
          item: payloadItens.map(x => x.item).join(", "),
          requestId: requestIdAtual
        })
      });

      const txt = await resp.text();
      let res;
      try {
        res = JSON.parse(txt);
      } catch (e) {
        throw new Error("Resposta inválida do servidor.");
      }

      if (!res.sucesso) {
        SoundFX.play("error");
        mostrarAlertaErro(res.erro || "Não foi possível registrar seu anúncio.", !!res.requerVerificacaoAdmin);
        return;
      }

      SoundFX.play("success");
      document.getElementById("rjFormAnuncio")?.classList.add("hidden");
      const boxSuc = document.getElementById("rjSucessoBox");
      const prot = document.getElementById("rjSucessoProtocolo");
      const resu = document.getElementById("rjSucessoResumo");

      if (prot) prot.textContent = `Protocolo: ${res.id}`;
      if (resu) {
        resu.innerHTML = `
          <p><strong class="text-soft-ink">Anunciante:</strong> ${escaparHtml(conta?.nome || "")} @${escaparHtml(conta?.handleOficial || "")}</p>
          <p><strong class="text-soft-ink">CEG:</strong> ${escaparHtml(res.cegNome || cegSelecionada.nome)}</p>
          <p><strong class="text-soft-ink">Itens do lote:</strong> ${escaparHtml(res.item || payloadItens.map(x => x.item).join(", "))}</p>
          <p><strong class="text-soft-mint-deep">Pagamento:</strong> Todos os itens confirmados como quitados na planilha</p>`;
      }
      if (boxSuc) boxSuc.classList.remove("hidden");
      mostrarToast("Solicitação enviada para aprovação da Staff!", "sucesso");
      requestIdAtual = gerarUuidSimples();
    } catch (err) {
      SoundFX.play("error");
      mostrarAlertaErro("Erro de conexão ao validar o anúncio: " + err.message);
    } finally {
      enviando = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Enviar para Aprovação";
      }
    }
  }

  /* ==========================================
     GERENCIAMENTO DO PRÓPRIO ANÚNCIO NA LOJINHA
     ========================================== */
  function fecharMenusVendedor() {
    menuVendedorAbertoId = "";
    document.querySelectorAll("[data-rj-menu-id]").forEach(el => el.classList.add("hidden"));
    document.querySelectorAll(".rj-vendedor-menu-wrap button[aria-expanded]").forEach(b => b.setAttribute("aria-expanded", "false"));
  }

  function alternarMenuVendedor(anuncioId, evt) {
    if (evt) evt.stopPropagation();
    SoundFX.play("click");
    const jaAberto = menuVendedorAbertoId === anuncioId;
    fecharMenusVendedor();
    if (!jaAberto) {
      menuVendedorAbertoId = anuncioId;
      const menu = document.querySelector(`[data-rj-menu-id="${anuncioId}"]`);
      if (menu) menu.classList.remove("hidden");
      const btn = menu?.parentElement?.querySelector("button[aria-expanded]");
      if (btn) btn.setAttribute("aria-expanded", "true");
    }
  }

  function abrirConfirmacaoVendedor(anuncioId, acao, evt) {
    if (evt) evt.stopPropagation();
    fecharMenusVendedor();

    if (typeof BigHugAuth === "undefined" || !BigHugAuth.isLogado()) {
      mostrarToast("Faça login na sua conta para gerenciar seu anúncio.", "aviso");
      BigHugAuth?.abrirModalLogin();
      return;
    }

    const anuncio = repassesCache.find(x => x.id === anuncioId);
    if (!anuncio || !anuncio.ehMeuAnuncio) return;

    SoundFX.play("click");
    acaoVendedorPendente = {
      id: anuncio.id,
      acao: acao === "vendido" ? "vendido" : "remover",
      cegNome: anuncio.cegNome || "",
      item: anuncio.item || "",
      valor: anuncio.valor || ""
    };

    const ehVendido = acaoVendedorPendente.acao === "vendido";
    const tit = document.getElementById("rjVendConfTitulo");
    const msg = document.getElementById("rjVendConfMsg");
    const res = document.getElementById("rjVendConfResumo");
    const err = document.getElementById("rjVendConfErro");
    const btn = document.getElementById("btnRjVendConfExecutar");

    if (tit) tit.textContent = ehVendido ? "Marcar anúncio como vendido?" : "Remover anúncio da Lojinha?";
    if (msg) {
      msg.textContent = ehVendido
        ? "O item será marcado como vendido e retirado imediatamente da vitrine pública. O registro permanece salvo no histórico administrativo."
        : "O anúncio será retirado imediatamente da Lojinha BigHug e não ficará mais visível para outros visitantes. O histórico permanece preservado para consulta administrativa.";
    }
    if (res) {
      res.innerHTML = `
        <p class="font-display text-sm font-semibold text-soft-ink">${escaparHtml(anuncio.cegNome || "CEG")}</p>
        ${anuncio.item ? `<p class="text-xs text-soft-muted">Item: <strong class="text-soft-ink">${escaparHtml(anuncio.item)}</strong></p>` : ``}
        ${anuncio.valor ? `<p class="text-xs font-bold text-soft-pink-deep">${escaparHtml(anuncio.valor)}</p>` : ``}`;
    }
    if (err) { err.textContent = ""; err.classList.add("hidden"); }
    if (btn) {
      btn.disabled = false;
      btn.textContent = ehVendido ? "Confirmar venda" : "Remover anúncio";
      btn.className = ehVendido
        ? "btn-interactive btn-sheen bg-soft-mint hover:bg-soft-mint-deep text-white font-display text-sm py-2.5 rounded-2xl cursor-pointer disabled:opacity-60 disabled:cursor-wait"
        : "btn-interactive bg-soft-pink-deep hover:bg-rose-700 text-white font-display text-sm py-2.5 rounded-2xl cursor-pointer disabled:opacity-60 disabled:cursor-wait";
    }

    abrirModalSuave("modalConfirmarAcaoVendedorRepasse");
  }

  function fecharConfirmacaoVendedor() {
    if (executandoAcaoVendedor) return;
    acaoVendedorPendente = null;
    fecharModalSuave("modalConfirmarAcaoVendedorRepasse");
  }

  async function executarAcaoVendedor() {
    if (!acaoVendedorPendente || executandoAcaoVendedor) return;
    if (typeof BigHugAuth === "undefined" || !BigHugAuth.isLogado()) {
      mostrarToast("Sua sessão expirou. Faça login novamente.", "aviso");
      fecharConfirmacaoVendedor();
      BigHugAuth?.abrirModalLogin();
      return;
    }

    const { id, acao } = acaoVendedorPendente;
    const ehVendido = acao === "vendido";
    const btn = document.getElementById("btnRjVendConfExecutar");
    const err = document.getElementById("rjVendConfErro");

    executandoAcaoVendedor = true;
    if (err) err.classList.add("hidden");
    if (btn) {
      btn.disabled = true;
      btn.textContent = ehVendido ? "Marcando como vendido..." : "Removendo...";
    }

    try {
      const resp = await fetch(API_URL_INTER, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "vendedorAlterarStatusRepasseJoiner",
          userToken: BigHugAuth.getToken(),
          id,
          acao
        })
      });
      const res = JSON.parse(await resp.text());

      if (!res || !res.sucesso) {
        SoundFX.play("error");
        if (res && res.userAuthError) {
          executandoAcaoVendedor = false;
          fecharConfirmacaoVendedor();
          mostrarToast(res.erro || "Sua sessão expirou. Faça login novamente.", "aviso");
          BigHugAuth?.abrirModalLogin();
          return;
        }
        if (err) {
          err.textContent = (res && res.erro) ? res.erro : "Não foi possível concluir a ação.";
          err.classList.remove("hidden");
        }
        return;
      }

      // Retira imediatamente da vitrine local e atualiza contadores
      repassesCache = repassesCache.filter(x => x.id !== id);
      atualizarContadoresAbas();
      renderizarVitrine();

      executandoAcaoVendedor = false;
      acaoVendedorPendente = null;
      fecharModalSuave("modalConfirmarAcaoVendedorRepasse");
      SoundFX.play("success");
      mostrarToast(
        ehVendido
          ? "Anúncio marcado como vendido e retirado da Lojinha!"
          : "Anúncio removido da Lojinha com sucesso!",
        "sucesso"
      );
    } catch (e) {
      SoundFX.play("error");
      if (err) {
        err.textContent = "Erro de conexão ao atualizar anúncio. Tente novamente.";
        err.classList.remove("hidden");
      }
    } finally {
      executandoAcaoVendedor = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = ehVendido ? "Confirmar venda" : "Remover anúncio";
      }
    }
  }

  document.addEventListener("click", (evt) => {
    if (!menuVendedorAbertoId) return;
    if (!evt.target.closest(".rj-vendedor-menu-wrap")) {
      fecharMenusVendedor();
    }
  });

  document.addEventListener("keydown", (evt) => {
    if (evt.key === "Escape" && menuVendedorAbertoId) {
      fecharMenusVendedor();
    }
  });

  return {
    inicializar,
    carregarVitrine,
    alternarMenuVendedor,
    abrirConfirmacaoVendedor,
    fecharConfirmacaoVendedor,
    executarAcaoVendedor,
    trocarAba,
    filtrarTipo,
    atualizarBusca,
    abrirFotoCard,
    abrirPerfilAnunciante,
    abrirModalAnunciar,
    fecharModalAnunciar,
    resetarFormularioAnuncio,
    filtrarTipoCegModal,
    atualizarBuscaCegModal,
    selecionarCegModal,
    buscarItensNaPlanilha,
    alternarItemModal,
    limparItensSelecionadosModal,
    formatarWhatsappInput,
    enviarFormularioAnuncio
  };
})();
