/* ==========================================
   BIGHUG CEGs — ÁREA PESSOAL "MEU PERFIL" (REDESIGN EDITORIAL v3)
   Arquivo: js/perfil.js
   - Calendário como aba padrão (inclusive ao reabrir / recarregar)
   - Navegação principal limpa: Calendário | Minhas Claims
   - Botão "Editar perfil" abre área própria de edição (perfil, e-mail, senha)
   - Data discreta "Na BigHug desde [data]" baseada no primeiro login
   - Editor de recorte interativo (Avatar 1:1 & Banner 3.8:1) com rodapé fixo
   ========================================== */
const PerfilUsuario = (() => {
  const MESES_PT = [
    "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
  ];
  const MESES_CURTOS = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
  const TEMAS = [
    { id: "pink", nome: "Rosa", cor: "#E87A9E" },
    { id: "lilac", nome: "Lilás", cor: "#9575DF" },
    { id: "blue", nome: "Azul", cor: "#68A6DA" },
    { id: "mint", nome: "Menta", cor: "#45B089" },
    { id: "yellow", nome: "Amarelo", cor: "#D99B38" }
  ];

  let aberto = false;
  let editandoPerfil = false;
  let abaAtual = "calendario";
  let claimsCarregadas = false;
  let carregandoClaims = false;
  let eventosCalendario = [];
  let calAno = new Date().getFullYear();
  let calMes = new Date().getMonth();
  let calDiaSelecionado = "";

  const cropState = {
    tipo: "avatar",
    img: null,
    zoom: 1,
    minZoom: 1,
    maxZoom: 3,
    offsetX: 0,
    offsetY: 0,
    dragging: false,
    startX: 0,
    startY: 0,
    startOffX: 0,
    startOffY: 0,
    stageW: 0,
    stageH: 0,
    cropW: 200,
    cropH: 200,
    listenersBound: false
  };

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

  function formatarDataEntradaExtenso(rawStr) {
    const s = String(rawStr || "").trim();
    if (!s) return "";

    // 1. Formato brasileiro DD/MM/YYYY (com ou sem hora)
    const mBr = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (mBr) {
      const dia = parseInt(mBr[1], 10);
      const mesIdx = parseInt(mBr[2], 10) - 1;
      const ano = mBr[3];
      if (mesIdx >= 0 && mesIdx <= 11) {
        return `${dia} de ${MESES_PT[mesIdx].toLowerCase()} de ${ano}`;
      }
    }

    // 2. Formato ISO YYYY-MM-DD
    const mIso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (mIso) {
      const dia = parseInt(mIso[3], 10);
      const mesIdx = parseInt(mIso[2], 10) - 1;
      const ano = mIso[1];
      if (mesIdx >= 0 && mesIdx <= 11) {
        return `${dia} de ${MESES_PT[mesIdx].toLowerCase()} de ${ano}`;
      }
    }

    // 3. Fallback seguro para Date string antiga em cache local (ex.: "Thu Dec 31 2026...")
    const dt = new Date(s);
    if (!isNaN(dt.getTime())) {
      const dia = dt.getDate();
      const mesIdx = dt.getMonth();
      const ano = dt.getFullYear();
      if (mesIdx >= 0 && mesIdx <= 11) {
        return `${dia} de ${MESES_PT[mesIdx].toLowerCase()} de ${ano}`;
      }
    }

    return "";
  }

  /* ==========================================
     ABRIR / FECHAR ÁREA DO PERFIL
     ========================================== */
  async function abrir(forcarRecarregar = false) {
    if (!BigHugAuth || !BigHugAuth.isLogado()) {
      BigHugAuth?.abrirModalLogin();
      return;
    }

    SoundFX.play("click");

    ["heroSection", "estadoInicial", "paginaInterna", "painelAdmin", "barraVoltarResultados"].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.classList.add("hidden");
    });

    document.body.classList.remove("admin-mode");
    if (typeof AdminPanel !== "undefined" && typeof AdminPanel.restaurarResultadosParaHome === "function") {
      AdminPanel.restaurarResultadosParaHome();
    }
    document.body.classList.add("perfil-mode");
    const secPerfil = document.getElementById("view-perfil");
    if (secPerfil) secPerfil.classList.remove("hidden", "is-leaving");
    aberto = true;
    editandoPerfil = false;
    abaAtual = "calendario"; // Calendário sempre selecionado por padrão

    const veioDeOutroContexto = (typeof obterContextoRenderClaims === "function" && obterContextoRenderClaims() !== "perfil");
    if (veioDeOutroContexto) {
      claimsCarregadas = false;
    }

    alternarModoEdicao(false);
    renderizarCabecalhoPerfil();
    if (typeof AdminPanel !== "undefined" && typeof AdminPanel.verificarAcessoVinculadoUI === "function") AdminPanel.verificarAcessoVinculadoUI();
    preencherFormularioConfig();
    trocarAba("calendario", true);

    window.scrollTo({ top: 0, behavior: prefereMovimentoReduzido() ? "auto" : "smooth" });

    if (!claimsCarregadas || forcarRecarregar) {
      await carregarMinhasClaims();
    } else if (typeof filtrarResultados === "function" && Array.isArray(cacheDados) && cacheDados.length > 0) {
      filtrarResultados(filtroAtual || "todos", true, 0, true);
    }
  }

  function fecharSeAberto() {
    document.body.classList.remove("perfil-mode");
    if (!aberto) return;
    aberto = false;
    editandoPerfil = false;
    claimsCarregadas = false;
    eventosCalendario = [];
    const secPerfil = document.getElementById("view-perfil");
    if (secPerfil) secPerfil.classList.add("hidden");
    if (typeof voltarParaInicio === "function") voltarParaInicio();
  }

  function sairParaInicio() {
    restaurarTemaSalvo();
    document.body.classList.remove("perfil-mode");
    aberto = false;
    editandoPerfil = false;
    if (typeof voltarParaInicio === "function") voltarParaInicio();
  }

  function isAberto() {
    return aberto;
  }

  /* ==========================================
     MODO DEDICADO "EDITAR PERFIL"
     ========================================== */
  function alternarModoEdicao(ativar) {
    editandoPerfil = Boolean(ativar);
    const mainView = document.getElementById("pf-main-view");
    const editView = document.getElementById("pf-edit-view");
    const painelResumo = document.getElementById("painelResumo");
    const resultados = document.getElementById("resultados");
    const paginacao = document.getElementById("paginacaoContainer");

    if (mainView) mainView.classList.toggle("hidden", editandoPerfil);
    if (editView) editView.classList.toggle("hidden", !editandoPerfil);

    if (editandoPerfil) {
      if (painelResumo) painelResumo.classList.add("hidden");
      if (resultados) resultados.classList.add("hidden");
      if (paginacao) paginacao.classList.add("hidden");
      preencherFormularioConfig();
    } else {
      trocarAba(abaAtual || "calendario", true);
    }
  }

  function abrirEdicao() {
    SoundFX.play("click");
    alternarModoEdicao(true);
    window.scrollTo({ top: 0, behavior: prefereMovimentoReduzido() ? "auto" : "smooth" });
  }

  function restaurarTemaSalvo() {
    const conta = BigHugAuth.getConta();
    const temaSiteSalvo = (conta && conta.perfil && conta.perfil.temaSite) || "light";
    const temaCorSalvo = (conta && conta.perfil && conta.perfil.temaCor) || "pink";
    BigHugAuth.aplicarTemaSite(temaSiteSalvo);
    const secPerfil = document.getElementById("view-perfil");
    if (secPerfil) secPerfil.setAttribute("data-theme", temaCorSalvo);
  }

  function fecharEdicao() {
    SoundFX.play("back");
    restaurarTemaSalvo();
    alternarModoEdicao(false);
    window.scrollTo({ top: 0, behavior: prefereMovimentoReduzido() ? "auto" : "smooth" });
  }

  /* ==========================================
     CABEÇALHO EDITORIAL PERSONALIZÁVEL
     ========================================== */
  function renderizarCabecalhoPerfil() {
    const conta = BigHugAuth.getConta();
    if (!conta) return;

    const secPerfil = document.getElementById("view-perfil");
    const tema = (conta.perfil && conta.perfil.temaCor) || "pink";
    if (secPerfil) secPerfil.setAttribute("data-theme", tema);

    const bannerEl = document.getElementById("pfBannerBg");
    if (bannerEl) {
      const bUrl = (conta.perfil && conta.perfil.bannerUrl) || "";
      bannerEl.style.backgroundImage = "";
      let imgEl = bannerEl.querySelector("img.pf-banner-img");
      if (bUrl) {
        if (!imgEl) {
          imgEl = document.createElement("img");
          imgEl.className = "pf-banner-img";
          imgEl.alt = "Banner do perfil";
          bannerEl.insertBefore(imgEl, bannerEl.firstChild);
        }
        imgEl.src = bUrl;
      } else if (imgEl) {
        imgEl.remove();
      }
    }

    const avatarEl = document.getElementById("pfAvatarBox");
    if (avatarEl) {
      const aUrl = conta.perfil && conta.perfil.avatarUrl;
      if (aUrl) {
        avatarEl.innerHTML = `<img src="${escaparHtml(aUrl)}" alt="${escaparHtml(conta.nome)}" class="w-full h-full object-cover">`;
      } else {
        avatarEl.innerHTML = `<span class="font-display text-3xl font-semibold" style="color:var(--pf-accent-deep)">${escaparHtml(obterIniciais(conta.nome))}</span>`;
      }
    }

    const nomeEl = document.getElementById("pfNomeExibicao");
    const handleEl = document.getElementById("pfHandleOficial");
    const bioEl = document.getElementById("pfBioTexto");
    const sinceWrap = document.getElementById("pfMemberSinceWrap");
    const sinceTxt = document.getElementById("pfMemberSinceTexto");

    if (nomeEl) nomeEl.textContent = conta.nome || "Minihug";
    if (handleEl) handleEl.textContent = "@" + (conta.handleOficial || "");
    if (bioEl) {
      const bio = String((conta.perfil && conta.perfil.bio) || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
      bioEl.style.whiteSpace = "pre-wrap";
      bioEl.style.wordBreak = "break-word";
      if (bio) {
        bioEl.innerHTML = escaparHtml(bio).replace(/\n/g, "<br>");
      } else {
        bioEl.textContent = "Adicione uma bio curta em Editar perfil para deixar sua página com a sua cara.";
      }
      bioEl.classList.toggle("italic", !bio);
      bioEl.style.opacity = bio ? "1" : "0.65";
    }

    const dataEntradaFmt = formatarDataEntradaExtenso(conta.primeiroLoginEm);
    if (sinceWrap && sinceTxt) {
      if (dataEntradaFmt) {
        sinceTxt.textContent = `Na BigHug desde ${dataEntradaFmt}`;
        sinceWrap.classList.remove("hidden");
      } else {
        sinceWrap.classList.add("hidden");
      }
    }

    renderizarSeletorTemas(tema);
  }

  function atualizarContadoresAbas() {
    const cClaims = document.getElementById("pfTabCountClaims");
    const cCal = document.getElementById("pfTabCountCal");
    if (cClaims) cClaims.textContent = String(Array.isArray(cacheDados) ? cacheDados.length : 0);
    if (cCal) {
      const pendentesCal = eventosCalendario.filter(e => !e.pago).length;
      cCal.textContent = String(pendentesCal);
    }
  }

  function renderizarSeletorTemas(temaAtual) {
    const box = document.getElementById("pfSeletorTemas");
    if (!box) return;
    box.innerHTML = TEMAS.map(t => `
      <button
        type="button"
        title="Tema ${t.nome}"
        aria-label="Tema ${t.nome}"
        onclick="PerfilUsuario.selecionarTemaPreview('${t.id}')"
        style="background:${t.cor};"
        class="pf-theme-dot ${t.id === temaAtual ? "is-selected" : ""}">
      </button>
    `).join("");
  }

  function selecionarTemaPreview(temaId) {
    SoundFX.play("click");
    const secPerfil = document.getElementById("view-perfil");
    if (secPerfil) secPerfil.setAttribute("data-theme", temaId);
    const hidden = document.getElementById("pfCfgTema");
    if (hidden) hidden.value = temaId;
    renderizarSeletorTemas(temaId);
  }

  function atualizarBotoesTemaSite(temaSite) {
    const val = (temaSite === "dark") ? "dark" : "light";
    ["light", "dark"].forEach(k => {
      const btn = document.getElementById(`pfSiteTheme-${k}`);
      if (btn) {
        btn.classList.toggle("is-selected", k === val);
        btn.setAttribute("aria-pressed", k === val ? "true" : "false");
      }
    });
  }

  function selecionarTemaSitePreview(temaSite) {
    SoundFX.play("click");
    const val = (temaSite === "dark") ? "dark" : "light";
    const hidden = document.getElementById("pfCfgTemaSite");
    if (hidden) hidden.value = val;
    atualizarBotoesTemaSite(val);
    BigHugAuth.aplicarTemaSite(val);
  }

  /* ==========================================
     NAVEGAÇÃO PRINCIPAL: CALENDÁRIO | MINHAS CLAIMS
     ========================================== */
  function trocarAba(aba, silencioso = false) {
    if (!silencioso) SoundFX.play("filter");
    abaAtual = (aba === "claims") ? "claims" : "calendario";

    ["calendario", "claims"].forEach(k => {
      const btn = document.getElementById(`pf-tab-${k}`);
      if (btn) btn.classList.toggle("is-active", k === abaAtual);
    });

    const secCal = document.getElementById("pf-sec-calendario");
    const secClaims = document.getElementById("pf-sec-claims");
    const painelResumo = document.getElementById("painelResumo");
    const resultados = document.getElementById("resultados");
    const paginacao = document.getElementById("paginacaoContainer");

    if (secCal) secCal.classList.toggle("hidden", abaAtual !== "calendario");
    if (secClaims) secClaims.classList.toggle("hidden", abaAtual !== "claims");

    if (abaAtual === "claims") {
      document.body.classList.remove("admin-mode");
      if (typeof AdminPanel !== "undefined" && typeof AdminPanel.restaurarResultadosParaHome === "function") {
        AdminPanel.restaurarResultadosParaHome();
      }
    }

    const mostrarClaimsDom = !editandoPerfil && (abaAtual === "claims") && claimsCarregadas && Array.isArray(cacheDados) && cacheDados.length > 0;
    if (painelResumo) painelResumo.classList.toggle("hidden", !mostrarClaimsDom);
    if (resultados) resultados.classList.toggle("hidden", editandoPerfil || abaAtual !== "claims");
    if (paginacao && (editandoPerfil || abaAtual !== "claims")) {
      paginacao.classList.add("hidden");
    } else if (mostrarClaimsDom) {
      const precisaSincronizarCards =
        (typeof obterContextoRenderClaims === "function" && obterContextoRenderClaims() !== "perfil") ||
        (resultados && resultados.querySelectorAll(".ceg-card").length === 0);
      if (precisaSincronizarCards && typeof definirContextoRenderClaims === "function" && typeof filtrarResultados === "function") {
        definirContextoRenderClaims("perfil");
        filtrarResultados(filtroAtual || "todos", true, 0, true);
      } else if (typeof renderizarPaginacao === "function") {
        renderizarPaginacao();
      }
    } else if (!editandoPerfil && abaAtual === "claims" && !claimsCarregadas && !carregandoClaims) {
      carregarMinhasClaims();
    }

    if (abaAtual === "calendario") renderizarCalendario();
  }

  /* ==========================================
     CARREGAMENTO DAS CLAIMS (ALIMENTA CALENDÁRIO E MINHAS CLAIMS)
     ========================================== */
  async function carregarMinhasClaims() {
    if (carregandoClaims) return;
    const token = BigHugAuth.getToken();
    if (!token) return;

    carregandoClaims = true;
    const loading = document.getElementById("loading");
    const vazioBox = document.getElementById("pfClaimsVazio");
    const painelResumo = document.getElementById("painelResumo");
    const resultados = document.getElementById("resultados");
    const paginacao = document.getElementById("paginacaoContainer");

    if (vazioBox) vazioBox.classList.add("hidden");
    if (painelResumo) painelResumo.classList.add("hidden");
    if (paginacao) paginacao.classList.add("hidden");
    if (resultados) resultados.innerHTML = "";
    if (loading && !editandoPerfil && abaAtual === "claims") {
      loading.classList.remove("hidden", "is-leaving");
    }

    try {
      const res = await BigHugAuth.postHub({
        action: "perfilObterMinhasClaims",
        userToken: token
      });

      if (loading) loading.classList.add("hidden");

      if (!res.sucesso) {
        if (res.userAuthError) {
          mostrarToast("Sua sessão expirou. Entre novamente.", "aviso");
          fecharSeAberto();
          BigHugAuth.abrirModalLogin();
          return;
        }
        mostrarToast(res.erro || "Não foi possível carregar suas Claims agora.", "erro");
        return;
      }

      if (res.conta) {
        BigHugAuth.atualizarContaLocal(res.conta, token);
        renderizarCabecalhoPerfil();
      }

      claimsCarregadas = true;

      if (res.avisoNacional) {
        mostrarToast(res.avisoNacional, "aviso");
      }

      const totalCegs = typeof aplicarPacoteClaimsAutenticado === "function"
        ? aplicarPacoteClaimsAutenticado(res, { modoPerfil: true })
        : 0;

      extrairEventosCalendarioDeCache();
      atualizarContadoresAbas();

      if (totalCegs === 0) {
        if (painelResumo) painelResumo.classList.add("hidden");
        if (vazioBox) vazioBox.classList.remove("hidden");
      } else {
        if (vazioBox) vazioBox.classList.add("hidden");
      }

      // Garante visibilidade correta conforme a aba ativa (Calendário é o padrão)
      if (editandoPerfil || abaAtual !== "claims") {
        if (painelResumo) painelResumo.classList.add("hidden");
        if (resultados) resultados.classList.add("hidden");
        if (paginacao) paginacao.classList.add("hidden");
      }

      if (abaAtual === "calendario") renderizarCalendario();
    } catch (err) {
      if (loading) loading.classList.add("hidden");
      mostrarToast("Erro ao carregar suas Claims: " + err.message, "erro");
    } finally {
      carregandoClaims = false;
    }
  }

  /* ==========================================
     CALENDÁRIO PESSOAL (PROTAGONISTA)
     ========================================== */
  function extrairChaveDataISO(parcela) {
    const iso = String(parcela.vencimentoIso || "").trim();
    const mIso = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (mIso) return `${mIso[1]}-${mIso[2]}-${mIso[3]}`;

    const txt = String(parcela.limiteEfetivoTexto || parcela.prazoOriginalTexto || parcela.prazo || "").trim();
    const mDMY = txt.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    if (mDMY) {
      const ano = mDMY[3].length === 2 ? `20${mDMY[3]}` : mDMY[3];
      return `${ano}-${mDMY[2].padStart(2, "0")}-${mDMY[1].padStart(2, "0")}`;
    }
    return "";
  }

  function labelCategoria(p) {
    if (p.origem === "admin") return p.tituloCurto || p.categoriaLabel || "Cobrança";
    if (p.rotuloCaixa) return p.rotuloCaixa;
    if (p.categoria === "frete_inter") return "Frete Internacional";
    if (p.categoria === "frete_nacional") return "Frete Nacional";
    if (p.categoria === "taxa_rf") return "Taxa da RF";
    return "Item";
  }

  function extrairEventosCalendarioDeCache() {
    eventosCalendario = [];
    if (!Array.isArray(cacheDados) || cacheDados.length === 0) return;

    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const hojeMs = hoje.getTime();
    const cincoDiasMs = 5 * 24 * 60 * 60 * 1000;

    cacheDados.forEach(cegItem => {
      const listaParcelas = Array.isArray(cegItem.parcelas) ? cegItem.parcelas : [];
      listaParcelas.forEach(p => {
        const dataChave = extrairChaveDataISO(p);
        if (!dataChave) return;

        const [ano, mes, dia] = dataChave.split("-").map(Number);
        const dtEv = new Date(ano, mes - 1, dia);
        dtEv.setHours(0, 0, 0, 0);
        const diffMs = dtEv.getTime() - hojeMs;

        let status = "avencer";
        if (p.pago) status = "pago";
        else if (p.temMulta || p.vencida || diffMs < 0) status = "vencido";
        else if (diffMs <= cincoDiasMs) status = "proximo";

        const valorFinal = (!p.pago && p.temMulta && p.valorAtualizadoFormatado)
          ? p.valorAtualizadoFormatado
          : (p.valor || (p.valorOriginalCentavos ? formatarMoedaCentavosBRL(p.valorOriginalCentavos) : "—"));

        eventosCalendario.push({
          dataChave,
          ceg: cegItem.ceg,
          cegTipo: cegItem.tipo === "inter" ? "Internacional" : "Nacional",
          categoria: labelCategoria(p),
          valor: valorFinal,
          status,
          pago: Boolean(p.pago),
          temMulta: Boolean(!p.pago && p.temMulta),
          extensaoAtiva: Boolean(!p.pago && p.extensaoAtiva)
        });
      });
    });

    eventosCalendario.sort((a, b) => a.dataChave.localeCompare(b.dataChave));
  }

  function navegarMes(delta) {
    SoundFX.play("click");
    calMes += delta;
    if (calMes < 0) { calMes = 11; calAno--; }
    if (calMes > 11) { calMes = 0; calAno++; }
    renderizarCalendario();
  }

  function irParaHojeCalendario() {
    SoundFX.play("click");
    const h = new Date();
    calAno = h.getFullYear();
    calMes = h.getMonth();
    calDiaSelecionado = `${calAno}-${String(calMes + 1).padStart(2, "0")}-${String(h.getDate()).padStart(2, "0")}`;
    renderizarCalendario();
  }

  function selecionarDiaCalendario(dataChave) {
    SoundFX.play("click");
    calDiaSelecionado = (calDiaSelecionado === dataChave) ? "" : dataChave;
    renderizarCalendario();
  }

  function renderizarCardEventoCal(ev) {
    const badge = ev.pago
      ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-soft-mint-soft text-soft-mint-deep border border-soft-mint-border">Pago</span>`
      : ev.status === "vencido"
        ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full inad-badge-multa border">${ev.temMulta ? "Multa" : "Vencido"}</span>`
        : ev.status === "proximo"
          ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-soft-yellow-soft text-soft-yellow-deep border border-soft-yellow-border">Próximo</span>`
          : `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-soft-blue-soft text-soft-blue-deep border border-soft-blue-border">${ev.extensaoAtiva ? "Estendido" : "A vencer"}</span>`;

    const [, m, d] = ev.dataChave.split("-");
    const mesCurto = MESES_CURTOS[Math.max(0, Math.min(11, parseInt(m, 10) - 1))] || m;

    return `
      <div class="pf-agenda-item">
        <div class="pf-date-pill">
          <span class="pf-date-pill-day tabular-nums">${d}</span>
          <span class="pf-date-pill-mon">${mesCurto}</span>
        </div>
        <div class="min-w-0 flex-1 space-y-0.5">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-xs font-bold text-soft-ink truncate">${escaparHtml(ev.ceg)}</span>
            ${badge}
          </div>
          <p class="text-[11px] font-semibold text-soft-muted">${escaparHtml(ev.categoria)} · <strong class="text-soft-ink">${escaparHtml(ev.valor)}</strong></p>
        </div>
        ${!ev.pago ? `
          <button type="button" onclick="abrirModalPagamento()" class="pf-btn-ghost shrink-0 !py-1.5 !px-3 !text-[11px]">
            Pagar
          </button>` : ``}
      </div>`;
  }

  function renderizarCalendario() {
    const tituloEl = document.getElementById("pfCalMesTitulo");
    const gradeEl = document.getElementById("pfCalGrade");
    const detalhesEl = document.getElementById("pfCalDetalhes");
    if (!tituloEl || !gradeEl || !detalhesEl) return;

    tituloEl.textContent = `${MESES_PT[calMes]} ${calAno}`;

    const mapaPorDia = {};
    eventosCalendario.forEach(ev => {
      if (!mapaPorDia[ev.dataChave]) mapaPorDia[ev.dataChave] = [];
      mapaPorDia[ev.dataChave].push(ev);
    });

    const primeiroDiaSemana = new Date(calAno, calMes, 1).getDay();
    const totalDiasMes = new Date(calAno, calMes + 1, 0).getDate();
    const hoje = new Date();
    const hojeChave = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;

    let html = "";
    for (let i = 0; i < primeiroDiaSemana; i++) {
      html += `<div class="pf-cal-day is-empty"></div>`;
    }

    for (let d = 1; d <= totalDiasMes; d++) {
      const chave = `${calAno}-${String(calMes + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const evs = mapaPorDia[chave] || [];
      const isToday = chave === hojeChave;
      const isSelected = chave === calDiaSelecionado;

      const dotsHtml = evs.slice(0, 4).map(e => `<span class="pf-cal-dot pf-dot-${e.status}"></span>`).join("");
      const extraCount = evs.length > 4 ? `<span class="text-[9px] font-bold text-soft-faint">+${evs.length - 4}</span>` : "";

      html += `
        <button
          type="button"
          onclick="PerfilUsuario.selecionarDiaCalendario('${chave}')"
          class="pf-cal-day ${isToday ? "is-today" : ""} ${isSelected ? "is-selected" : ""}">
          <span class="pf-cal-num tabular-nums">${d}</span>
          <div class="pf-cal-dots">${dotsHtml}${extraCount}</div>
        </button>`;
    }

    gradeEl.innerHTML = html;

    if (!calDiaSelecionado) {
      if (!claimsCarregadas && carregandoClaims) {
        detalhesEl.innerHTML = `<p class="text-xs font-semibold text-soft-muted">Carregando seus vencimentos...</p>`;
        return;
      }
      const pendentes = eventosCalendario.filter(e => !e.pago).slice(0, 6);
      if (pendentes.length === 0) {
        detalhesEl.innerHTML = `
          <div class="space-y-1.5">
            <p class="text-xs font-extrabold text-soft-ink">Próximos vencimentos</p>
            <p class="text-xs text-soft-muted leading-relaxed">Nenhum vencimento pendente no momento. Toque em qualquer data do calendário para consultar detalhes.</p>
          </div>`;
      } else {
        detalhesEl.innerHTML = `
          <div class="space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <p class="text-xs font-extrabold text-soft-ink">Próximos vencimentos (${pendentes.length})</p>
            </div>
            ${pendentes.map(ev => renderizarCardEventoCal(ev)).join("")}
          </div>`;
      }
      return;
    }

    const evsDia = mapaPorDia[calDiaSelecionado] || [];
    const [aSel, mSel, dSel] = calDiaSelecionado.split("-");
    const dataFmt = `${dSel}/${mSel}/${aSel}`;

    if (evsDia.length === 0) {
      detalhesEl.innerHTML = `
        <div class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <p class="text-xs font-extrabold text-soft-ink">${dataFmt}</p>
            <button type="button" onclick="PerfilUsuario.selecionarDiaCalendario('')" class="text-[11px] font-bold text-soft-muted hover:text-soft-ink cursor-pointer">Ver próximos</button>
          </div>
          <p class="text-xs text-soft-muted">Nenhum vencimento registrado para esta data.</p>
        </div>`;
      return;
    }

    detalhesEl.innerHTML = `
      <div class="space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <p class="text-xs font-extrabold text-soft-ink">Vencimentos em ${dataFmt} (${evsDia.length})</p>
          <button type="button" onclick="PerfilUsuario.selecionarDiaCalendario('')" class="text-[11px] font-bold text-soft-muted hover:text-soft-ink cursor-pointer">Ver próximos</button>
        </div>
        ${evsDia.map(ev => renderizarCardEventoCal(ev)).join("")}
      </div>`;
  }

  /* ==========================================
     CONFIGURAÇÕES DA CONTA (ÁREA DEDICADA "EDITAR PERFIL")
     ========================================== */
  function preencherFormularioConfig() {
    const conta = BigHugAuth.getConta();
    if (!conta) return;
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ""; };
    setVal("pfCfgNome", conta.nome);
    setVal("pfCfgWhatsapp", conta.whatsapp);
    setVal("pfCfgBio", (conta.perfil && conta.perfil.bio) || "");
    const temaSiteAtual = (conta.perfil && conta.perfil.temaSite === "dark") ? "dark" : "light";
    setVal("pfCfgTema", (conta.perfil && conta.perfil.temaCor) || "pink");
    setVal("pfCfgTemaSite", temaSiteAtual);
    setVal("pfCfgEmailAtual", conta.email);
    const hBadge = document.getElementById("pfCfgHandleTravado");
    if (hBadge) hBadge.textContent = "@" + (conta.handleOficial || "");
    renderizarSeletorTemas((conta.perfil && conta.perfil.temaCor) || "pink");
    atualizarBotoesTemaSite(temaSiteAtual);
    atualizarBotoesRemoverMidia(conta);
  }

  function atualizarBotoesRemoverMidia(contaParam) {
    const conta = contaParam || BigHugAuth.getConta();
    const temAvatar = Boolean(conta && conta.perfil && conta.perfil.avatarUrl);
    const temBanner = Boolean(conta && conta.perfil && conta.perfil.bannerUrl);
    const btnAv = document.getElementById("btnPfRemoverAvatar");
    const btnBn = document.getElementById("btnPfRemoverBanner");
    if (btnAv) btnAv.classList.toggle("hidden", !temAvatar);
    if (btnBn) btnBn.classList.toggle("hidden", !temBanner);
  }

  async function salvarDadosPerfil(evt) {
    if (evt) evt.preventDefault();
    const token = BigHugAuth.getToken();
    if (!token) return;

    const nome = (document.getElementById("pfCfgNome")?.value || "").trim();
    const whatsapp = (document.getElementById("pfCfgWhatsapp")?.value || "").trim();
    const bio = String(document.getElementById("pfCfgBio")?.value || "").replace(/\r\n/g, "\n").trim();
    const temaCor = (document.getElementById("pfCfgTema")?.value || "pink").trim();
    const temaSite = (document.getElementById("pfCfgTemaSite")?.value === "dark") ? "dark" : "light";
    const btn = document.getElementById("btnPfSalvarPerfil");

    if (btn) { btn.disabled = true; btn.textContent = "Salvando..."; }

    try {
      const res = await BigHugAuth.postHub({
        action: "contaAtualizarPerfil",
        userToken: token,
        nome,
        whatsapp,
        bio,
        temaCor,
        temaSite
      });
      if (!res.sucesso) {
        SoundFX.play("error");
        mostrarToast(res.erro || "Erro ao salvar perfil.", "erro");
        return;
      }
      BigHugAuth.atualizarContaLocal(res.conta, token);
      renderizarCabecalhoPerfil();
      SoundFX.play("success");
      mostrarToast("Perfil atualizado com sucesso!", "sucesso");
    } catch (err) {
      SoundFX.play("error");
      mostrarToast("Erro de conexão: " + err.message, "erro");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Salvar alterações"; }
    }
  }

  async function alterarEmail(evt) {
    if (evt) evt.preventDefault();
    const token = BigHugAuth.getToken();
    if (!token) return;

    const novoEmail = (document.getElementById("pfCfgNovoEmail")?.value || "").trim();
    const senhaAtual = document.getElementById("pfCfgEmailSenha")?.value || "";
    const btn = document.getElementById("btnPfAlterarEmail");

    if (!novoEmail || !senhaAtual) {
      mostrarToast("Informe o novo e-mail e sua senha atual.", "aviso");
      return;
    }

    if (btn) { btn.disabled = true; btn.textContent = "Atualizando..."; }

    try {
      const senhaDerivada = await BigHugAuth.derivarSenhaCliente(senhaAtual);
      const res = await BigHugAuth.postHub({
        action: "contaAlterarEmail",
        userToken: token,
        novoEmail,
        senhaAtual: senhaDerivada
      });
      if (!res.sucesso) {
        SoundFX.play("error");
        mostrarToast(res.erro || "Não foi possível alterar o e-mail.", "erro");
        return;
      }
      const conta = BigHugAuth.getConta();
      if (conta) {
        conta.email = res.email;
        BigHugAuth.atualizarContaLocal(conta, token);
      }
      document.getElementById("formPfAlterarEmail")?.reset();
      preencherFormularioConfig();
      SoundFX.play("success");
      mostrarToast("E-mail atualizado com sucesso!", "sucesso");
    } catch (err) {
      SoundFX.play("error");
      mostrarToast("Erro de conexão: " + err.message, "erro");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Atualizar e-mail"; }
    }
  }

  async function alterarSenha(evt) {
    if (evt) evt.preventDefault();
    const token = BigHugAuth.getToken();
    if (!token) return;

    const senhaAtual = document.getElementById("pfCfgSenhaAtual")?.value || "";
    const novaSenha = document.getElementById("pfCfgNovaSenha")?.value || "";
    const confirmar = document.getElementById("pfCfgConfSenha")?.value || "";
    const btn = document.getElementById("btnPfAlterarSenha");

    if (novaSenha.length < 8) {
      mostrarToast("A nova senha deve ter pelo menos 8 caracteres.", "aviso");
      return;
    }
    if (novaSenha !== confirmar) {
      mostrarToast("A confirmação da nova senha não confere.", "aviso");
      return;
    }

    if (btn) { btn.disabled = true; btn.textContent = "Alterando..."; }

    try {
      const [atualDeriv, novaDeriv] = await Promise.all([
        BigHugAuth.derivarSenhaCliente(senhaAtual),
        BigHugAuth.derivarSenhaCliente(novaSenha)
      ]);
      const res = await BigHugAuth.postHub({
        action: "contaAlterarSenha",
        userToken: token,
        senhaAtual: atualDeriv,
        novaSenha: novaDeriv,
        confirmPassword: novaDeriv
      });
      if (!res.sucesso) {
        SoundFX.play("error");
        mostrarToast(res.erro || "Não foi possível alterar a senha.", "erro");
        return;
      }
      const conta = BigHugAuth.getConta();
      if (conta && res.userToken) {
        BigHugAuth.atualizarContaLocal(conta, res.userToken);
      }
      document.getElementById("formPfAlterarSenha")?.reset();
      SoundFX.play("success");
      mostrarToast("Senha alterada com sucesso!", "sucesso");
    } catch (err) {
      SoundFX.play("error");
      mostrarToast("Erro de conexão: " + err.message, "erro");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Alterar senha"; }
    }
  }

  /* ==========================================
     EDITOR DE RECORTE INTERATIVO (AVATAR 1:1 & BANNER 3.8:1)
     ========================================== */
  function dispararUploadImagem(tipo) {
    SoundFX.play("click");
    const input = document.getElementById(tipo === "banner" ? "pfInputBanner" : "pfInputAvatar");
    if (input) {
      input.value = "";
      input.click();
    }
  }

  function processarUploadImagem(input, tipo) {
    const file = input && input.files && input.files[0];
    if (!file) return;

    const tiposPermitidos = ["image/jpeg", "image/png", "image/webp"];
    if (!tiposPermitidos.includes(file.type)) {
      SoundFX.play("error");
      mostrarToast("Formato inválido. Envie apenas JPG, PNG ou WebP.", "erro");
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      SoundFX.play("error");
      mostrarToast("Arquivo muito grande para abrir no editor.", "erro");
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => abrirModalRecorte(img, tipo);
      img.onerror = () => mostrarToast("Não foi possível carregar esta imagem.", "erro");
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  function abrirModalRecorte(img, tipo) {
    cropState.tipo = tipo === "banner" ? "banner" : "avatar";
    cropState.img = img;
    cropState.zoom = 1;
    cropState.offsetX = 0;
    cropState.offsetY = 0;

    const titulo = document.getElementById("pfCropTitulo");
    const sub = document.getElementById("pfCropSub");
    const prevWrap = document.getElementById("pfCropPreviewWrap");

    if (titulo) titulo.textContent = cropState.tipo === "banner" ? "Ajustar banner do perfil" : "Ajustar foto de perfil";
    if (sub) sub.textContent = "Arraste para posicionar e use o zoom para enquadrar.";
    if (prevWrap) {
      prevWrap.className = cropState.tipo === "banner" ? "pf-crop-preview-banner" : "pf-crop-preview-avatar";
    }

    const slider = document.getElementById("pfCropZoomRange");
    if (slider) slider.value = "1";
    const zoomLbl = document.getElementById("pfCropZoomLabel");
    if (zoomLbl) zoomLbl.textContent = "100%";

    abrirModalSuave("modalPerfilRecorte");

    setTimeout(() => {
      inicializarCanvasRecorte();
      desenharRecorte();
    }, 60);
  }

  function inicializarCanvasRecorte() {
    const stage = document.getElementById("pfCropStage");
    const canvas = document.getElementById("pfCropCanvas");
    if (!stage || !canvas || !cropState.img) return;

    const rect = stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cropState.stageW = Math.max(260, Math.round(rect.width));
    cropState.stageH = Math.max(200, Math.round(rect.height));

    canvas.width = cropState.stageW * dpr;
    canvas.height = cropState.stageH * dpr;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (cropState.tipo === "banner") {
      const maxW = cropState.stageW - 32;
      const maxH = cropState.stageH - 44;
      const ratio = 3.8;
      let w = maxW;
      let h = w / ratio;
      if (h > maxH) { h = maxH; w = h * ratio; }
      cropState.cropW = Math.round(w);
      cropState.cropH = Math.round(h);
    } else {
      const lado = Math.round(Math.min(cropState.stageW - 48, cropState.stageH - 32, 212));
      cropState.cropW = lado;
      cropState.cropH = lado;
    }

    const img = cropState.img;
    cropState.minZoom = Math.max(cropState.cropW / img.width, cropState.cropH / img.height);
    cropState.zoom = 1;
    cropState.offsetX = 0;
    cropState.offsetY = 0;

    if (!cropState.listenersBound) {
      cropState.listenersBound = true;

      stage.addEventListener("pointerdown", (e) => {
        cropState.dragging = true;
        cropState.startX = e.clientX;
        cropState.startY = e.clientY;
        cropState.startOffX = cropState.offsetX;
        cropState.startOffY = cropState.offsetY;
        stage.setPointerCapture?.(e.pointerId);
      });

      stage.addEventListener("pointermove", (e) => {
        if (!cropState.dragging) return;
        cropState.offsetX = cropState.startOffX + (e.clientX - cropState.startX);
        cropState.offsetY = cropState.startOffY + (e.clientY - cropState.startY);
        limitarOffsetsRecorte();
        desenharRecorte();
      });

      const endDrag = () => { cropState.dragging = false; };
      stage.addEventListener("pointerup", endDrag);
      stage.addEventListener("pointercancel", endDrag);

      stage.addEventListener("wheel", (e) => {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.12 : -0.12;
        ajustarZoomRecorte(cropState.zoom + delta);
      }, { passive: false });
    }
  }

  function limitarOffsetsRecorte() {
    if (!cropState.img) return;
    const scale = cropState.minZoom * cropState.zoom;
    const drawW = cropState.img.width * scale;
    const drawH = cropState.img.height * scale;
    const maxOffX = Math.max(0, (drawW - cropState.cropW) / 2);
    const maxOffY = Math.max(0, (drawH - cropState.cropH) / 2);
    cropState.offsetX = Math.min(maxOffX, Math.max(-maxOffX, cropState.offsetX));
    cropState.offsetY = Math.min(maxOffY, Math.max(-maxOffY, cropState.offsetY));
  }

  function ajustarZoomRecorte(novoZoom) {
    const z = Math.min(cropState.maxZoom, Math.max(1, Number(novoZoom) || 1));
    cropState.zoom = z;
    limitarOffsetsRecorte();
    const slider = document.getElementById("pfCropZoomRange");
    if (slider) slider.value = String(z.toFixed(2));
    const lbl = document.getElementById("pfCropZoomLabel");
    if (lbl) lbl.textContent = `${Math.round(z * 100)}%`;
    desenharRecorte();
  }

  function centralizarRecorte() {
    SoundFX.play("click");
    cropState.zoom = 1;
    cropState.offsetX = 0;
    cropState.offsetY = 0;
    ajustarZoomRecorte(1);
  }

  function desenharRecorte() {
    const canvas = document.getElementById("pfCropCanvas");
    if (!canvas || !cropState.img) return;
    const ctx = canvas.getContext("2d");
    const { stageW, stageH, cropW, cropH, img, minZoom, zoom, offsetX, offsetY, tipo } = cropState;

    ctx.clearRect(0, 0, stageW, stageH);

    const scale = minZoom * zoom;
    const drawW = img.width * scale;
    const drawH = img.height * scale;
    const x = (stageW - drawW) / 2 + offsetX;
    const y = (stageH - drawH) / 2 + offsetY;

    ctx.drawImage(img, x, y, drawW, drawH);

    const cx = (stageW - cropW) / 2;
    const cy = (stageH - cropH) / 2;

    ctx.save();
    ctx.fillStyle = "rgba(24, 16, 21, 0.58)";
    ctx.beginPath();
    ctx.rect(0, 0, stageW, stageH);
    if (tipo === "avatar") {
      ctx.arc(stageW / 2, stageH / 2, cropW / 2, 0, Math.PI * 2, true);
    } else {
      ctx.rect(cx + cropW, cy, -cropW, cropH);
    }
    ctx.fill("evenodd");

    ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    if (tipo === "avatar") {
      ctx.arc(stageW / 2, stageH / 2, cropW / 2, 0, Math.PI * 2);
    } else {
      ctx.rect(cx, cy, cropW, cropH);
    }
    ctx.stroke();
    ctx.restore();

    atualizarPreviewRecorte();
  }

  function atualizarPreviewRecorte() {
    const prevCanvas = document.getElementById("pfCropPreviewCanvas");
    if (!prevCanvas || !cropState.img) return;
    const { tipo, img, minZoom, zoom, offsetX, offsetY, cropW, cropH } = cropState;

    const outW = tipo === "banner" ? 280 : 104;
    const outH = tipo === "banner" ? 76 : 104;
    if (prevCanvas.width !== outW) prevCanvas.width = outW;
    if (prevCanvas.height !== outH) prevCanvas.height = outH;

    const ctx = prevCanvas.getContext("2d");
    ctx.clearRect(0, 0, outW, outH);

    const scale = minZoom * zoom;
    const sx = ((img.width * scale - cropW) / 2 - offsetX) / scale;
    const sy = ((img.height * scale - cropH) / 2 - offsetY) / scale;
    const sw = cropW / scale;
    const sh = cropH / scale;

    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
  }

  async function confirmarRecorteEEnviar() {
    if (!cropState.img) return;
    const btn = document.getElementById("btnPfCropConfirmar");
    const { tipo, img, minZoom, zoom, offsetX, offsetY, cropW, cropH } = cropState;

    const outW = tipo === "banner" ? 1520 : 512;
    const outH = tipo === "banner" ? 400 : 512;

    const off = document.createElement("canvas");
    off.width = outW;
    off.height = outH;
    const ctx = off.getContext("2d");

    const scale = minZoom * zoom;
    const sx = ((img.width * scale - cropW) / 2 - offsetX) / scale;
    const sy = ((img.height * scale - cropH) / 2 - offsetY) / scale;
    const sw = cropW / scale;
    const sh = cropH / scale;

    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

    const dataUrl = off.toDataURL("image/jpeg", 0.9);
    const base64 = dataUrl.split(",")[1];

    if (btn) { btn.disabled = true; btn.textContent = "Salvando..."; }

    try {
      const token = BigHugAuth.getToken();
      const res = await BigHugAuth.postHub({
        action: "contaUploadImagemPerfil",
        userToken: token,
        tipo,
        base64
      });

      if (!res.sucesso) {
        SoundFX.play("error");
        mostrarToast(res.erro || "Erro ao salvar imagem.", "erro");
        return;
      }

      const conta = BigHugAuth.getConta();
      if (conta) {
        conta.perfil = conta.perfil || {};
        if (tipo === "banner") conta.perfil.bannerUrl = res.url;
        else conta.perfil.avatarUrl = res.url;
        BigHugAuth.atualizarContaLocal(conta, token);
      }
      renderizarCabecalhoPerfil();
      atualizarBotoesRemoverMidia(conta);
      fecharModalSuave("modalPerfilRecorte");
      SoundFX.play("success");
      mostrarToast(`${tipo === "banner" ? "Banner" : "Foto de perfil"} atualizado com sucesso!`, "sucesso");
    } catch (err) {
      SoundFX.play("error");
      mostrarToast("Erro ao enviar imagem: " + err.message, "erro");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Salvar recorte"; }
    }
  }

  async function removerImagemPerfil(tipo) {
    const ehBanner = tipo === "banner";
    const label = ehBanner ? "banner do perfil" : "foto de perfil";
    if (!window.confirm(`Deseja remover seu ${label}? O arquivo anterior será movido para a lixeira.`)) {
      return;
    }

    const token = BigHugAuth.getToken();
    if (!token) {
      mostrarToast("Sua sessão expirou. Faça login novamente.", "aviso");
      BigHugAuth?.abrirModalLogin();
      return;
    }

    const btn = document.getElementById(ehBanner ? "btnPfRemoverBanner" : "btnPfRemoverAvatar");
    const txtOriginal = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "Removendo..."; }

    try {
      const res = await BigHugAuth.postHub({
        action: "contaRemoverImagemPerfil",
        userToken: token,
        tipo: ehBanner ? "banner" : "avatar"
      });

      if (!res || !res.sucesso) {
        SoundFX.play("error");
        mostrarToast((res && res.erro) || `Não foi possível remover o ${label}.`, "erro");
        return;
      }

      const contaAtualizada = res.conta || BigHugAuth.getConta();
      if (contaAtualizada) {
        contaAtualizada.perfil = contaAtualizada.perfil || {};
        if (ehBanner) contaAtualizada.perfil.bannerUrl = "";
        else contaAtualizada.perfil.avatarUrl = "";
        BigHugAuth.atualizarContaLocal(contaAtualizada, token);
      }

      renderizarCabecalhoPerfil();
      atualizarBotoesRemoverMidia(contaAtualizada);
      SoundFX.play("success");
      mostrarToast(`${ehBanner ? "Banner" : "Foto de perfil"} removido com sucesso!`, "sucesso");
    } catch (err) {
      SoundFX.play("error");
      mostrarToast("Erro de conexão ao remover imagem: " + err.message, "erro");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = txtOriginal; }
    }
  }


  /* ==========================================
     REPASSE INTEGRADO EM MINHAS CLAIMS (MODAL 2 ETAPAS)
     ========================================== */
  let repEstado = {
    cegNome: "",
    cegTipo: "nacional",
    itensCard: "",
    itensLista: [],
    selecionados: [], // array de índices em itensLista
    requestId: "",
    enviando: false
  };

  function repGerarRequestId() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
    return "req_" + Date.now() + "_" + Math.random().toString(36).slice(2, 10);
  }

  function repMostrarEtapa(etapa) {
    ["pfRepEtapa1", "pfRepEtapa2", "pfRepEtapaSucesso"].forEach(id => {
      document.getElementById(id)?.classList.toggle("hidden", id !== etapa);
    });
  }

  function repExibirErro(msg) {
    const el = document.getElementById("pfRepErro");
    if (!el) return;
    if (!msg) {
      el.classList.add("hidden");
      el.textContent = "";
    } else {
      el.textContent = msg;
      el.classList.remove("hidden");
    }
  }

  async function abrirModalRepasseCeg(cegNome, cegTipo, itensCardTexto) {
    if (typeof BigHugAuth === "undefined" || !BigHugAuth.isLogado()) {
      mostrarToast("Faça login para solicitar um repasse.", "aviso");
      return;
    }

    SoundFX.play("click");
    repEstado = {
      cegNome: String(cegNome || "").trim(),
      cegTipo: String(cegTipo || "nacional").toLowerCase() === "inter" ? "inter" : "nacional",
      itensCard: String(itensCardTexto || "").trim(),
      itensLista: [],
      selecionados: [],
      requestId: repGerarRequestId(),
      enviando: false
    };

    const tituloCeg = document.getElementById("pfRepCegNome");
    const badgeTipo = document.getElementById("pfRepCegTipo");
    const listaEl = document.getElementById("pfRepListaItens");
    const resumoSel = document.getElementById("pfRepResumoSelecionados");
    const btnAvancar = document.getElementById("btnPfRepAvancar");

    if (tituloCeg) tituloCeg.textContent = repEstado.cegNome;
    if (badgeTipo) {
      badgeTipo.textContent = repEstado.cegTipo === "inter" ? "Internacional" : "Nacional";
      badgeTipo.className = repEstado.cegTipo === "inter"
        ? "text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-soft-lilac-soft text-soft-lilac-deep border border-soft-lilac-border shrink-0"
        : "text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-soft-blue-soft text-soft-blue-deep border border-soft-blue-border shrink-0";
    }

    ["pfRepRecebeNome", "pfRepRecebeHandle", "pfRepRecebeWhatsapp", "pfRepObs"].forEach(id => {
      const inp = document.getElementById(id);
      if (inp) inp.value = "";
    });
    repExibirErro("");
    if (resumoSel) resumoSel.textContent = "Nenhum item selecionado";
    if (btnAvancar) btnAvancar.disabled = true;
    if (listaEl) {
      listaEl.innerHTML = `<div class="py-5 text-center text-xs font-semibold text-soft-muted">Verificando itens elegíveis na planilha...</div>`;
    }

    repMostrarEtapa("pfRepEtapa1");
    abrirModalSuave("modalPerfilRepasse");

    try {
      const res = await BigHugAuth.postHub({
        action: "perfilListarItensElegiveisRepasse",
        userToken: BigHugAuth.getToken(),
        cegTipo: repEstado.cegTipo,
        cegNome: repEstado.cegNome,
        itensCard: repEstado.itensCard
      });

      if (!res.sucesso) {
        if (listaEl) {
          listaEl.innerHTML = `<div class="p-3.5 rounded-2xl bg-soft-pink-soft border border-soft-pink-border text-xs font-semibold text-soft-pink-deep">${escaparHtml(res.erro || "Não foi possível carregar os itens.")}</div>`;
        }
        return;
      }

      repEstado.cegNome = res.cegNome || repEstado.cegNome;
      if (tituloCeg) tituloCeg.textContent = repEstado.cegNome;
      repEstado.itensLista = Array.isArray(res.itens) ? res.itens : [];
      renderizarItensRepasseModal();
    } catch (err) {
      if (listaEl) {
        listaEl.innerHTML = `<div class="p-3.5 rounded-2xl bg-soft-pink-soft border border-soft-pink-border text-xs font-semibold text-soft-pink-deep">Erro ao verificar itens: ${escaparHtml(err.message)}</div>`;
      }
    }
  }

  function renderizarItensRepasseModal() {
    const listaEl = document.getElementById("pfRepListaItens");
    const resumoSel = document.getElementById("pfRepResumoSelecionados");
    const btnAvancar = document.getElementById("btnPfRepAvancar");
    if (!listaEl) return;

    const itens = repEstado.itensLista || [];
    const elegiveis = itens.filter(it => it.elegivel);

    if (itens.length === 0) {
      listaEl.innerHTML = `<div class="p-4 rounded-2xl bg-soft-bg border border-soft-divider text-center text-xs font-semibold text-soft-muted">Nenhum item encontrado para você nesta CEG.</div>`;
      if (resumoSel) resumoSel.textContent = "Nenhum item disponível para repasse";
      if (btnAvancar) btnAvancar.disabled = true;
      return;
    }

    const badgePorStatus = (st) => {
      if (st === "disponivel") return `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-soft-mint-soft text-soft-mint-deep border border-soft-mint-border">Disponível</span>`;
      if (st === "pagamento_pendente") return `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-soft-pink-soft text-soft-pink-deep border border-soft-pink-border">Pagamento pendente</span>`;
      if (st === "repasse_em_andamento") return `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-soft-yellow-soft text-soft-yellow-deep border border-soft-yellow-border">Repasse em andamento</span>`;
      return `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-soft-bg text-soft-muted border border-soft-border">Indisponível</span>`;
    };

    listaEl.innerHTML = itens.map((it, idx) => {
      const checked = repEstado.selecionados.includes(idx);
      const disabled = !it.elegivel;
      return `
        <label class="flex items-start gap-3 p-3 rounded-2xl border transition-colors ${
          disabled
            ? "bg-soft-bg/60 border-soft-divider opacity-75 cursor-not-allowed"
            : checked
              ? "bg-soft-pink-soft/65 border-soft-pink cursor-pointer"
              : "bg-white border-soft-border hover:border-soft-pink-border cursor-pointer"
        }">
          <input
            type="checkbox"
            ${checked ? "checked" : ""}
            ${disabled ? "disabled" : ""}
            onchange="PerfilUsuario.alternarItemRepasse(${idx}, this.checked)"
            class="mt-0.5 rounded border-soft-border text-soft-pink focus:ring-soft-pink shrink-0">
          <div class="flex-1 min-w-0 space-y-1">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <span class="text-xs font-bold text-soft-ink break-words">${escaparHtml(it.item)}</span>
              ${badgePorStatus(it.status)}
            </div>
            <p class="text-[11px] font-semibold ${disabled ? "text-soft-muted" : "text-soft-mint-deep"} leading-snug">${escaparHtml(it.motivo || "")}</p>
          </div>
        </label>`;
    }).join("");

    if (elegiveis.length === 0) {
      listaEl.innerHTML += `<div class="mt-2 p-3 rounded-2xl bg-soft-yellow-soft/80 border border-soft-yellow-border text-[11px] font-semibold text-soft-yellow-deep">Não há itens disponíveis para repasse nesta CEG no momento.</div>`;
    }

    const nomesSel = repEstado.selecionados.map(i => repEstado.itensLista[i]?.item).filter(Boolean);
    if (resumoSel) {
      resumoSel.innerHTML = nomesSel.length > 0
        ? `Selecionados (${nomesSel.length}): <strong class="text-soft-pink-deep">${escaparHtml(nomesSel.join(", "))}</strong>`
        : (elegiveis.length > 0 ? "Selecione um ou mais itens disponíveis acima" : "Nenhum item elegível para repasse");
    }
    if (btnAvancar) {
      btnAvancar.disabled = (elegiveis.length === 0 || nomesSel.length === 0);
    }
  }

  function alternarItemRepasse(idx, marcado) {
    const it = repEstado.itensLista[idx];
    if (!it || !it.elegivel) return;
    SoundFX.play("click");
    if (marcado) {
      if (!repEstado.selecionados.includes(idx)) repEstado.selecionados.push(idx);
    } else {
      repEstado.selecionados = repEstado.selecionados.filter(i => i !== idx);
    }
    repExibirErro("");
    renderizarItensRepasseModal();
  }

  function avancarResumoRepasse(evt) {
    if (evt) evt.preventDefault();
    repExibirErro("");

    const itensSel = repEstado.selecionados.map(i => repEstado.itensLista[i]).filter(Boolean);
    if (itensSel.length === 0) {
      repExibirErro("Selecione pelo menos um item disponível para repassar.");
      return;
    }

    const recebeNome = String(document.getElementById("pfRepRecebeNome")?.value || "").trim();
    const recebeHandleRaw = String(document.getElementById("pfRepRecebeHandle")?.value || "").trim();
    const recebeHandleLimpo = recebeHandleRaw.toLowerCase().replace(/^@+/, "");
    const recebeWhatsapp = String(document.getElementById("pfRepRecebeWhatsapp")?.value || "").trim();
    const obs = String(document.getElementById("pfRepObs")?.value || "").trim();

    if (recebeNome.length < 2) {
      repExibirErro("Informe o nome de quem receberá o repasse.");
      return;
    }
    if (!/^[a-z0-9._-]{2,40}$/.test(recebeHandleLimpo)) {
      repExibirErro("Informe um @ válido de quem receberá o repasse.");
      return;
    }
    const digWpp = recebeWhatsapp.replace(/\D/g, "");
    if (digWpp.length < 10 || digWpp.length > 13) {
      repExibirErro("Informe um número de WhatsApp válido (com DDD) de quem receberá.");
      return;
    }

    const resumoBox = document.getElementById("pfRepResumoConfirmacao");
    if (resumoBox) {
      resumoBox.innerHTML = `
        <div><span class="text-soft-faint">CEG de origem:</span> <strong class="text-soft-ink">${escaparHtml(repEstado.cegNome)}</strong> <span class="text-[10px] font-bold text-soft-muted">(${repEstado.cegTipo === "inter" ? "Internacional" : "Nacional"})</span></div>
        <div><span class="text-soft-faint">Itens selecionados:</span> <strong class="text-soft-pink-deep">${escaparHtml(itensSel.map(x => x.item).join(", "))}</strong></div>
        <div class="pt-2 border-t border-soft-divider"><span class="text-soft-faint">Nome de quem receberá:</span> <strong class="text-soft-ink">${escaparHtml(recebeNome)}</strong></div>
        <div><span class="text-soft-faint">@ de quem receberá:</span> <strong class="text-soft-ink">@${escaparHtml(recebeHandleLimpo)}</strong></div>
        <div><span class="text-soft-faint">WhatsApp de quem receberá:</span> <strong class="text-soft-ink">${escaparHtml(recebeWhatsapp)}</strong></div>
        ${obs ? `<div class="pt-2 border-t border-soft-divider"><span class="text-soft-faint">Observações:</span> <span class="text-soft-ink">${escaparHtml(obs)}</span></div>` : ""}
      `;
    }

    SoundFX.play("click");
    repMostrarEtapa("pfRepEtapa2");
  }

  function voltarEdicaoRepasse() {
    SoundFX.play("back");
    repExibirErro("");
    repMostrarEtapa("pfRepEtapa1");
  }

  async function confirmarEnvioRepasse() {
    if (repEstado.enviando) return;
    const itensSel = repEstado.selecionados.map(i => repEstado.itensLista[i]).filter(Boolean);
    if (itensSel.length === 0) return;

    const recebeNome = String(document.getElementById("pfRepRecebeNome")?.value || "").trim();
    const recebeHandle = String(document.getElementById("pfRepRecebeHandle")?.value || "").trim().toLowerCase().replace(/^@+/, "");
    const recebeWhatsapp = String(document.getElementById("pfRepRecebeWhatsapp")?.value || "").trim();
    const observacaoUsuario = String(document.getElementById("pfRepObs")?.value || "").trim();
    const btn = document.getElementById("btnPfRepConfirmar");

    repEstado.enviando = true;
    if (btn) { btn.disabled = true; btn.setAttribute("aria-busy", "true"); btn.textContent = "Enviando solicitação..."; }

    try {
      const res = await BigHugAuth.postHub({
        action: "perfilRegistrarRepasse",
        userToken: BigHugAuth.getToken(),
        cegTipo: repEstado.cegTipo,
        cegNome: repEstado.cegNome,
        itens: itensSel.map(x => ({ rowIndex: x.rowIndex, item: x.item })),
        recebeNome,
        recebeHandle,
        recebeWhatsapp,
        observacaoUsuario,
        requestId: repEstado.requestId
      });

      if (!res.sucesso) {
        SoundFX.play("error");
        repMostrarEtapa("pfRepEtapa1");
        repExibirErro(res.erro || "Não foi possível registrar o repasse.");
        return;
      }

      const protoEl = document.getElementById("pfRepSucessoProtocolo");
      const detEl = document.getElementById("pfRepSucessoResumo");
      if (protoEl) protoEl.textContent = `Protocolo ${res.id || ""}`;
      if (detEl) {
        detEl.innerHTML = `
          <div><strong class="text-soft-ink">CEG:</strong> ${escaparHtml(res.cegNome || repEstado.cegNome)}</div>
          <div><strong class="text-soft-ink">Itens:</strong> ${escaparHtml(res.itens || itensSel.map(x => x.item).join(", "))}</div>
          <div><strong class="text-soft-ink">Destinatário:</strong> ${escaparHtml(res.recebeNome || (recebeNome + " @" + recebeHandle))}</div>
        `;
      }

      SoundFX.play("success");
      repMostrarEtapa("pfRepEtapaSucesso");
      mostrarToast("Solicitação de repasse encaminhada para análise administrativa!", "sucesso");
    } catch (err) {
      SoundFX.play("error");
      repMostrarEtapa("pfRepEtapa1");
      repExibirErro("Erro de conexão: " + err.message);
    } finally {
      repEstado.enviando = false;
      if (btn) { btn.disabled = false; btn.removeAttribute("aria-busy"); btn.textContent = "Confirmar solicitação"; }
    }
  }


  /* ==========================================
     PERFIL PÚBLICO DE OUTROS USUÁRIOS (LOJINHA -> REPASSES DE JOINERS)
     - Acessível sem exigir login
     - Exibe somente dados públicos (whitelist do backend)
     - Botão Chamar no WhatsApp usa link validado do backend (sem expor telefone cru)
     - Seção "Repasses anunciados" lista outros anúncios ativos sem repetir o de origem
     ========================================== */
  let pubEstado = {
    perfil: null,
    anuncioOrigem: null,
    outrosAnuncios: []
  };

  function anexarMsgWppPublico(baseUrl, msg) {
    const url = String(baseUrl || "").trim();
    if (!/^https:\/\/wa\.me\/\d{10,15}$/.test(url)) return "";
    return msg ? `${url}?text=${encodeURIComponent(msg)}` : url;
  }

  function detectarOrigemAntesPerfilPublico(anuncioOrigem) {
    if (anuncioOrigem) return { tipo: "pagina", pagina: "vendas", label: "Voltar para a Lojinha" };

    const isVis = (id) => {
      const el = document.getElementById(id);
      return Boolean(el && !el.classList.contains("hidden"));
    };

    if (isVis("painelAdmin")) return { tipo: "admin", label: "Voltar para o Painel" };
    if (isVis("view-perfil")) return { tipo: "perfil", label: "Voltar para o meu perfil" };
    if (isVis("paginaInterna")) {
      if (isVis("view-vendas")) return { tipo: "pagina", pagina: "vendas", label: "Voltar para a Lojinha" };
      if (isVis("view-claims")) return { tipo: "pagina", pagina: "claims", label: "Voltar para Claims" };
      if (isVis("view-masterlist")) return { tipo: "pagina", pagina: "masterlist", label: "Voltar para a Masterlist" };
      if (isVis("view-feedbacks")) return { tipo: "pagina", pagina: "feedbacks", label: "Voltar para Feedbacks" };
      if (isVis("view-equipe")) return { tipo: "pagina", pagina: "equipe", label: "Voltar para Nossa equipe" };
    }
    return { tipo: "inicio", label: "Voltar ao início" };
  }

  async function abrirPerfilPublico(userId, handle, anuncioOrigem = null) {
    SoundFX.play("click");
    const origemVoltar = detectarOrigemAntesPerfilPublico(anuncioOrigem);
    pubEstado = { perfil: null, anuncioOrigem: anuncioOrigem || null, outrosAnuncios: [], origemVoltar };

    const labelVoltar = document.getElementById("pfPubBtnVoltarLabel");
    if (labelVoltar) labelVoltar.textContent = origemVoltar.label;

    ["heroSection", "estadoInicial", "paginaInterna", "painelAdmin", "view-perfil", "barraVoltarResultados", "painelResumo", "paginacaoContainer", "loading"]
      .forEach(id => document.getElementById(id)?.classList.add("hidden"));
    document.body.classList.remove("perfil-mode");

    const secPub = document.getElementById("view-perfil-publico");
    const loadingEl = document.getElementById("pfPubLoading");
    const erroEl = document.getElementById("pfPubErro");
    const corpoEl = document.getElementById("pfPubCorpo");

    if (secPub) secPub.classList.remove("hidden", "is-leaving");
    if (loadingEl) loadingEl.classList.remove("hidden");
    if (erroEl) erroEl.classList.add("hidden");
    if (corpoEl) corpoEl.classList.add("hidden");

    window.scrollTo({ top: 0, behavior: prefereMovimentoReduzido() ? "auto" : "smooth" });

    try {
      const qs = userId
        ? `userId=${encodeURIComponent(userId)}`
        : `handle=${encodeURIComponent(handle || "")}`;
      const res = await fetch(`${API_URL_INTER}?action=perfilPublicoUsuario&${qs}&t=${Date.now()}`)
        .then(r => r.json());

      if (loadingEl) loadingEl.classList.add("hidden");

      if (!res || !res.sucesso || !res.perfilPublico) {
        if (erroEl) {
          erroEl.textContent = (res && res.erro) ? res.erro : "Não foi possível carregar este perfil público.";
          erroEl.classList.remove("hidden");
        }
        return;
      }

      pubEstado.perfil = res.perfilPublico;
      renderizarPerfilPublico();
      if (corpoEl) corpoEl.classList.remove("hidden");
    } catch (err) {
      if (loadingEl) loadingEl.classList.add("hidden");
      if (erroEl) {
        erroEl.textContent = "Erro ao carregar o perfil público. Tente novamente em instantes.";
        erroEl.classList.remove("hidden");
      }
    }
  }

  function fecharPerfilPublico() {
    SoundFX.play("back");
    const secPub = document.getElementById("view-perfil-publico");
    if (secPub) secPub.classList.add("hidden");

    const orig = pubEstado && pubEstado.origemVoltar ? pubEstado.origemVoltar : { tipo: "inicio" };
    if (orig.tipo === "pagina" && orig.pagina && typeof abrirPaginaInterna === "function") {
      abrirPaginaInterna(orig.pagina);
    } else if (orig.tipo === "perfil" && typeof BigHugAuth !== "undefined" && typeof BigHugAuth.acessarPerfil === "function") {
      BigHugAuth.acessarPerfil();
    } else if (orig.tipo === "admin" && typeof AdminPanel !== "undefined" && typeof AdminPanel.abrir === "function") {
      AdminPanel.abrir();
    } else if (typeof voltarParaInicio === "function") {
      voltarParaInicio();
    }
  }

  function abrirFotoRepassePublico(idx, imgEl) {
    const lista = pubEstado.outrosAnuncios || [];
    const lb = lista.map(it => ({
      url: it.fotoUrl,
      nome: `${it.cegNome}${it.item ? " — " + it.item : ""}${it.valor ? " (" + it.valor + ")" : ""}`
    }));
    if (typeof abrirLightbox === "function" && lb[idx]) {
      abrirLightbox(lb, idx, imgEl);
    }
  }

  function renderizarPerfilPublico() {
    const p = pubEstado.perfil;
    if (!p) return;

    const secPub = document.getElementById("view-perfil-publico");
    const tema = (p.perfil && p.perfil.temaCor) || "pink";
    if (secPub) secPub.setAttribute("data-theme", tema);

    const bannerEl = document.getElementById("pfPubBannerBg");
    if (bannerEl) {
      const bUrl = (p.perfil && p.perfil.bannerUrl) || "";
      let imgEl = bannerEl.querySelector("img.pf-banner-img");
      if (bUrl) {
        if (!imgEl) {
          imgEl = document.createElement("img");
          imgEl.className = "pf-banner-img";
          imgEl.alt = "Banner do perfil";
          bannerEl.insertBefore(imgEl, bannerEl.firstChild);
        }
        imgEl.src = bUrl;
      } else if (imgEl) {
        imgEl.remove();
      }
    }

    const avatarEl = document.getElementById("pfPubAvatarBox");
    if (avatarEl) {
      const aUrl = p.perfil && p.perfil.avatarUrl;
      if (aUrl) {
        avatarEl.innerHTML = `<img src="${escaparHtml(aUrl)}" alt="${escaparHtml(p.nome)}" class="w-full h-full object-cover">`;
      } else {
        avatarEl.innerHTML = `<span class="font-display text-3xl font-semibold" style="color:var(--pf-accent-deep)">${escaparHtml(obterIniciais(p.nome))}</span>`;
      }
    }

    const nomeEl = document.getElementById("pfPubNome");
    const handleEl = document.getElementById("pfPubHandle");
    const bioEl = document.getElementById("pfPubBio");
    const sinceWrap = document.getElementById("pfPubSinceWrap");
    const sinceTxt = document.getElementById("pfPubSinceTexto");
    const wppBtn = document.getElementById("pfPubBtnWhatsapp");

    if (nomeEl) nomeEl.textContent = p.nome || "Minihug";
    if (handleEl) handleEl.textContent = "@" + (p.handleOficial || "");
    if (bioEl) {
      const bio = String((p.perfil && p.perfil.bio) || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
      bioEl.style.whiteSpace = "pre-wrap";
      bioEl.style.wordBreak = "break-word";
      if (bio) {
        bioEl.innerHTML = escaparHtml(bio).replace(/\n/g, "<br>");
        bioEl.classList.remove("italic");
        bioEl.style.opacity = "1";
      } else {
        bioEl.textContent = "Este perfil ainda não adicionou uma biografia.";
        bioEl.classList.add("italic");
        bioEl.style.opacity = "0.65";
      }
    }

    const dataEntradaFmt = formatarDataEntradaExtenso(p.primeiroLoginEm);
    if (sinceWrap && sinceTxt) {
      if (dataEntradaFmt) {
        sinceTxt.textContent = `Na BigHug desde ${dataEntradaFmt}`;
        sinceWrap.classList.remove("hidden");
      } else {
        sinceWrap.classList.add("hidden");
      }
    }

    if (wppBtn) {
      const orig = pubEstado.anuncioOrigem;
      const msg = orig
        ? `Olá, ${p.nome || ""}! Vi seu anúncio de repasse do item "${orig.item || ""}" da CEG "${orig.cegNome || ""}" na Lojinha da BigHug e tenho interesse!`
        : `Olá, ${p.nome || ""}! Vi seu perfil na Lojinha da BigHug e gostaria de conversar sobre seus repasses.`;
      const href = anexarMsgWppPublico(p.contatoWhatsappUrl, msg);
      if (href) {
        wppBtn.href = href;
        wppBtn.classList.remove("hidden");
      } else {
        wppBtn.classList.add("hidden");
      }
    }

    // Seção "Repasses anunciados": exibe todos os anúncios ativos do joiner
    const outros = Array.isArray(p.repassesAtivos) ? p.repassesAtivos : [];
    pubEstado.outrosAnuncios = outros;

    const countEl = document.getElementById("pfPubRepassesCount");
    const gridEl = document.getElementById("pfPubListaRepasses");
    if (countEl) countEl.textContent = String(outros.length);
    if (!gridEl) return;

    if (outros.length === 0) {
      gridEl.innerHTML = `
        <div class="col-span-full pf-card text-center py-8 space-y-1.5">
          <p class="font-display text-base font-semibold text-soft-ink">Nenhum repasse disponível</p>
          <p class="text-xs text-soft-muted">No momento não existem repasses ativos anunciados por ${escaparHtml(p.nome || "este perfil")}.</p>
        </div>`;
      return;
    }

    gridEl.innerHTML = outros.map((an, idx) => {
      const ehInter = an.cegTipo === "inter";
      const badgeTipo = ehInter
        ? `<span class="text-[10px] font-bold text-soft-lilac-deep bg-soft-lilac-soft border border-soft-lilac-border px-2.5 py-0.5 rounded-full shrink-0">Inter</span>`
        : `<span class="text-[10px] font-bold text-soft-blue-deep bg-soft-blue-soft border border-soft-blue-border px-2.5 py-0.5 rounded-full shrink-0">Nacional</span>`;

      const msgItem = `Olá, ${p.nome || ""}! Vi no seu perfil da BigHug o repasse do item "${an.item || ""}" da CEG "${an.cegNome || ""}"${an.valor ? ` (${an.valor})` : ""} e tenho interesse!`;
      const linkItemWpp = anexarMsgWppPublico(p.contatoWhatsappUrl, msgItem);

      return `
        <article class="rj-modern-card bg-white rounded-[24px] border border-soft-border shadow-card overflow-hidden flex flex-col sm:flex-row min-w-0">
          <div class="relative sm:w-36 shrink-0 bg-soft-bg/80 p-2 flex items-center justify-center group">
            ${an.fotoUrl ? `
              <button
                type="button"
                onclick="PerfilUsuario.abrirFotoRepassePublico(${idx}, this.querySelector('img'))"
                aria-label="Ampliar foto do item"
                class="w-full h-36 sm:h-full min-h-[128px] flex items-center justify-center cursor-zoom-in overflow-hidden rounded-xl">
                <img
                  src="${escaparHtml(an.fotoUrl)}"
                  alt="${escaparHtml(an.item || an.cegNome)}"
                  loading="lazy"
                  class="max-w-full max-h-full w-auto h-auto object-contain rounded-xl transition-transform duration-300 group-hover:scale-[1.04]">
              </button>` : `
              <div class="w-full h-32 sm:h-full rounded-xl bg-soft-pink-soft/60 border border-soft-pink-border flex items-center justify-center text-xs font-bold text-soft-pink-deep">Sem foto</div>`}
          </div>
          <div class="p-4 flex-1 flex flex-col justify-between gap-2.5 min-w-0">
            <div class="space-y-1.5 min-w-0">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                ${badgeTipo}
                ${an.valor ? `<span class="font-display text-sm font-semibold text-soft-pink-deep tabular-nums">${escaparHtml(an.valor)}</span>` : ``}
              </div>
              <h4 class="font-display text-[15px] font-semibold text-soft-ink leading-snug break-words" title="${escaparHtml(an.cegNome)}">${escaparHtml(an.cegNome || "CEG")}</h4>
              ${an.item ? `<p class="text-xs font-bold text-soft-muted leading-snug break-words">Item: <span class="text-soft-ink">${escaparHtml(an.item)}</span></p>` : ``}
              ${an.descricao ? `<p class="text-xs font-medium text-soft-faint leading-relaxed break-words">${escaparHtml(an.descricao)}</p>` : ``}
            </div>
            <div class="pt-2 border-t border-soft-divider flex items-center justify-between gap-2">
              <button type="button" onclick="PerfilUsuario.abrirFotoRepassePublico(${idx}, null)" class="text-[11px] font-bold text-soft-pink-deep hover:underline cursor-pointer">
                Ver foto
              </button>
              ${linkItemWpp ? `
                <a href="${linkItemWpp}" target="_blank" rel="noopener noreferrer" onclick="SoundFX.play('click')" class="text-[11px] font-bold text-soft-mint-deep bg-soft-mint-soft border border-soft-mint-border px-3 py-1 rounded-full">
                  Tenho interesse
                </a>` : ``}
            </div>
          </div>
        </article>`;
    }).join("");
  }

  return {
    abrir,
    fecharSeAberto,
    sairParaInicio,
    isAberto,
    abrirEdicao,
    fecharEdicao,
    trocarAba,
    carregarMinhasClaims,
    selecionarTemaPreview,
    selecionarTemaSitePreview,
    navegarMes,
    irParaHojeCalendario,
    selecionarDiaCalendario,
    salvarDadosPerfil,
    alterarEmail,
    alterarSenha,
    dispararUploadImagem,
    processarUploadImagem,
    removerImagemPerfil,
    ajustarZoomRecorte,
    centralizarRecorte,
    confirmarRecorteEEnviar,
    abrirModalRepasseCeg,
    alternarItemRepasse,
    avancarResumoRepasse,
    voltarEdicaoRepasse,
    confirmarEnvioRepasse,
    abrirPerfilPublico,
    fecharPerfilPublico,
    abrirFotoRepassePublico
  };
})();
