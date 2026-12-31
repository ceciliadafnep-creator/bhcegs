/* ==========================================
   BIGHUG CEGs — ÁREA PESSOAL "MEU PERFIL" (ETAPA 4)
   Arquivo: js/perfil.js
   - Cabeçalho personalizável (Banner, Avatar, Nome, Bio, Tema + @ oficial travado)
   - Aba 1: Minhas Claims (100% dos dados financeiros, parcelas, multas, extensões, envios e fotos)
   - Aba 2: Calendário Pessoal (prazos reais das planilhas + extensões + cobranças manuais)
   - Aba 3: Configurações da Conta (editar dados, trocar e-mail, trocar senha, sair)
   ========================================== */
const PerfilUsuario = (() => {
  const MESES_PT = [
    "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
  ];
  const TEMAS = [
    { id: "pink", nome: "Rosa", cor: "#F27BA0" },
    { id: "lilac", nome: "Lilás", cor: "#9E7AE8" },
    { id: "blue", nome: "Azul", cor: "#6BAEE3" },
    { id: "mint", nome: "Menta", cor: "#42BA8F" },
    { id: "yellow", nome: "Amarelo", cor: "#E6A73C" }
  ];

  let aberto = false;
  let abaAtual = "claims";
  let claimsCarregadas = false;
  let carregandoClaims = false;
  let eventosCalendario = [];
  let calAno = new Date().getFullYear();
  let calMes = new Date().getMonth();
  let calDiaSelecionado = "";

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

  /* ==========================================
     ABRIR / FECHAR ÁREA DO PERFIL
     ========================================== */
  async function abrir(forcarRecarregar = false) {
    if (!BigHugAuth || !BigHugAuth.isLogado()) {
      BigHugAuth?.abrirModalLogin();
      return;
    }

    SoundFX.play("click");

    // Esconde outras telas
    ["heroSection", "estadoInicial", "paginaInterna", "painelAdmin", "barraVoltarResultados"].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.classList.add("hidden");
    });

    const secPerfil = document.getElementById("view-perfil");
    if (secPerfil) secPerfil.classList.remove("hidden", "is-leaving");
    aberto = true;

    renderizarCabecalhoPerfil();
    preencherFormularioConfig();
    trocarAba(abaAtual || "claims", true);

    window.scrollTo({ top: 0, behavior: prefereMovimentoReduzido() ? "auto" : "smooth" });

    if (!claimsCarregadas || forcarRecarregar) {
      await carregarMinhasClaims();
    }
  }

  function fecharSeAberto() {
    if (!aberto) return;
    aberto = false;
    claimsCarregadas = false;
    eventosCalendario = [];
    const secPerfil = document.getElementById("view-perfil");
    if (secPerfil) secPerfil.classList.add("hidden");
    if (typeof voltarParaInicio === "function") voltarParaInicio();
  }

  function isAberto() {
    return aberto;
  }

  /* ==========================================
     CABEÇALHO PERSONALIZÁVEL
     ========================================== */
  function renderizarCabecalhoPerfil() {
    const conta = BigHugAuth.getConta();
    if (!conta) return;

    const secPerfil = document.getElementById("view-perfil");
    const tema = (conta.perfil && conta.perfil.temaCor) || "pink";
    if (secPerfil) secPerfil.setAttribute("data-theme", tema);

    const bannerEl = document.getElementById("pfBannerBg");
    if (bannerEl) {
      const bUrl = conta.perfil && conta.perfil.bannerUrl;
      bannerEl.style.backgroundImage = bUrl ? `url('${bUrl.replace(/'/g, "\\'")}')` : "";
    }

    const avatarEl = document.getElementById("pfAvatarBox");
    if (avatarEl) {
      const aUrl = conta.perfil && conta.perfil.avatarUrl;
      if (aUrl) {
        avatarEl.innerHTML = `<img src="${escaparHtml(aUrl)}" alt="${escaparHtml(conta.nome)}" class="w-full h-full object-cover">`;
      } else {
        avatarEl.innerHTML = `<span class="font-display text-3xl font-semibold text-soft-pink-deep">${escaparHtml(obterIniciais(conta.nome))}</span>`;
      }
    }

    const nomeEl = document.getElementById("pfNomeExibicao");
    const handleEl = document.getElementById("pfHandleOficial");
    const bioEl = document.getElementById("pfBioTexto");

    if (nomeEl) nomeEl.textContent = conta.nome || "Minihug";
    if (handleEl) handleEl.textContent = "@" + (conta.handleOficial || "");
    if (bioEl) {
      const bio = (conta.perfil && conta.perfil.bio) || "";
      bioEl.textContent = bio || "Personalize sua bio, foto e tema na aba Configurações ♡";
      bioEl.classList.toggle("italic", !bio);
      bioEl.classList.toggle("text-soft-faint", !bio);
    }

    renderizarSeletorTemas(tema);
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

  /* ==========================================
     NAVEGAÇÃO ENTRE AS 3 ABAS DO PERFIL
     ========================================== */
  function trocarAba(aba, silencioso = false) {
    if (!silencioso) SoundFX.play("filter");
    abaAtual = aba;

    ["claims", "calendario", "config"].forEach(k => {
      const btn = document.getElementById(`pf-tab-${k}`);
      if (btn) btn.classList.toggle("is-active", k === aba);
    });

    const secClaims = document.getElementById("pf-sec-claims");
    const secCal = document.getElementById("pf-sec-calendario");
    const secCfg = document.getElementById("pf-sec-config");
    const painelResumo = document.getElementById("painelResumo");
    const resultados = document.getElementById("resultados");
    const paginacao = document.getElementById("paginacaoContainer");

    if (secClaims) secClaims.classList.toggle("hidden", aba !== "claims");
    if (secCal) secCal.classList.toggle("hidden", aba !== "calendario");
    if (secCfg) secCfg.classList.toggle("hidden", aba !== "config");

    // Controla a visibilidade dos containers compartilhados de Claims
    const mostrarClaimsDom = (aba === "claims") && claimsCarregadas && Array.isArray(cacheDados) && cacheDados.length > 0;
    if (painelResumo) painelResumo.classList.toggle("hidden", !mostrarClaimsDom);
    if (resultados) resultados.classList.toggle("hidden", aba !== "claims");
    if (paginacao && aba !== "claims") paginacao.classList.add("hidden");
    else if (aba === "claims" && mostrarClaimsDom && typeof renderizarPaginacao === "function") {
      renderizarPaginacao();
    }

    if (aba === "calendario") {
      renderizarCalendario();
    }
    if (aba === "config") {
      preencherFormularioConfig();
    }
  }

  /* ==========================================
     ABA 1: MINHAS CLAIMS (100% DOS DADOS FINANCEIROS)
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
    if (loading && abaAtual === "claims") loading.classList.remove("hidden", "is-leaving");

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

      // Usa exatamente o mesmo motor financeiro e visual do app.js
      const totalCegs = typeof aplicarPacoteClaimsAutenticado === "function"
        ? aplicarPacoteClaimsAutenticado(res, { modoPerfil: true })
        : 0;

      // Extrai eventos oficiais para o Calendário Pessoal
      extrairEventosCalendarioDeCache();

      if (totalCegs === 0) {
        if (painelResumo) painelResumo.classList.add("hidden");
        if (vazioBox && abaAtual === "claims") vazioBox.classList.remove("hidden");
      } else {
        if (vazioBox) vazioBox.classList.add("hidden");
        if (abaAtual !== "claims") {
          if (painelResumo) painelResumo.classList.add("hidden");
          if (resultados) resultados.classList.add("hidden");
          if (paginacao) paginacao.classList.add("hidden");
        }
      }

      if (abaAtual === "calendario") {
        renderizarCalendario();
      }
    } catch (err) {
      if (loading) loading.classList.add("hidden");
      mostrarToast("Erro ao carregar suas Claims: " + err.message, "erro");
    } finally {
      carregandoClaims = false;
    }
  }

  /* ==========================================
     ABA 2: CALENDÁRIO PESSOAL (DADOS OFICIAIS)
     ========================================== */
  function extrairChaveDataISO(parcela) {
    // 1. Prioriza vencimentoIso oficial
    const iso = String(parcela.vencimentoIso || "").trim();
    const mIso = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (mIso) return `${mIso[1]}-${mIso[2]}-${mIso[3]}`;

    // 2. Fallback: texto de limite efetivo / prazo (DD/MM/YYYY)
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
        if (p.pago) {
          status = "pago";
        } else if (p.temMulta || p.vencida || diffMs < 0) {
          status = "vencido";
        } else if (diffMs <= cincoDiasMs) {
          status = "proximo";
        }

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
          extensaoAtiva: Boolean(!p.pago && p.extensaoAtiva),
          prazoTexto: p.limiteEfetivoTexto || p.prazoOriginalTexto || p.prazo || ""
        });
      });
    });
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
    calDiaSelecionado = dataChave;
    renderizarCalendario();
  }

  function renderizarCalendario() {
    const tituloEl = document.getElementById("pfCalMesTitulo");
    const gradeEl = document.getElementById("pfCalGrade");
    const detalhesEl = document.getElementById("pfCalDetalhes");
    if (!tituloEl || !gradeEl || !detalhesEl) return;

    tituloEl.textContent = `${MESES_PT[calMes]} de ${calAno}`;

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

      const dotsHtml = evs.slice(0, 5).map(e => `<span class="pf-cal-dot pf-dot-${e.status}"></span>`).join("");
      const extraCount = evs.length > 5 ? `<span class="text-[9px] font-bold text-soft-muted">+${evs.length - 5}</span>` : "";

      html += `
        <button
          type="button"
          onclick="PerfilUsuario.selecionarDiaCalendario('${chave}')"
          class="pf-cal-day ${isToday ? "is-today" : ""} ${isSelected ? "is-selected" : ""}">
          <span class="text-xs font-extrabold ${isToday ? "text-soft-pink-deep" : "text-soft-ink"} tabular-nums">${d}</span>
          <div class="pf-cal-dots">${dotsHtml}${extraCount}</div>
        </button>`;
    }

    gradeEl.innerHTML = html;

    // Painel de detalhes do dia selecionado
    if (!calDiaSelecionado) {
      const totalMes = Object.keys(mapaPorDia).filter(k => k.startsWith(`${calAno}-${String(calMes + 1).padStart(2, "0")}-`)).length;
      detalhesEl.innerHTML = eventosCalendario.length === 0
        ? `<p class="text-xs font-semibold text-soft-muted text-center py-4">Nenhum vencimento registrado nas suas Claims no momento. Assim que você participar de uma CEG, os prazos aparecerão aqui automaticamente! ♡</p>`
        : `<p class="text-xs font-semibold text-soft-muted text-center py-4">${totalMes > 0 ? `Você tem prazos em <strong>${totalMes}</strong> dia(s) neste mês. Toque em uma data marcada para ver os detalhes.` : "Nenhum vencimento marcado neste mês. Use as setas para navegar entre os meses."}</p>`;
      return;
    }

    const evsDia = mapaPorDia[calDiaSelecionado] || [];
    const [aSel, mSel, dSel] = calDiaSelecionado.split("-");
    const dataFmt = `${dSel}/${mSel}/${aSel}`;

    if (evsDia.length === 0) {
      detalhesEl.innerHTML = `
        <div class="text-center py-4">
          <p class="text-xs font-bold text-soft-ink">${dataFmt}</p>
          <p class="text-xs text-soft-muted mt-1">Nenhum vencimento registrado para esta data.</p>
        </div>`;
      return;
    }

    detalhesEl.innerHTML = `
      <div class="space-y-2.5">
        <p class="text-xs font-extrabold text-soft-ink">Vencimentos em ${dataFmt} (${evsDia.length})</p>
        ${evsDia.map(ev => {
          const badge = ev.pago
            ? `<span class="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-soft-mint-soft text-soft-mint-deep border border-soft-mint-border">Pago</span>`
            : ev.status === "vencido"
              ? `<span class="text-[10px] font-bold px-2.5 py-0.5 rounded-full inad-badge-multa border">${ev.temMulta ? "Com multa" : "Vencido"}</span>`
              : ev.status === "proximo"
                ? `<span class="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-soft-yellow-soft text-soft-yellow-deep border border-soft-yellow-border">Próximo</span>`
                : `<span class="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-soft-blue-soft text-soft-blue-deep border border-soft-blue-border">${ev.extensaoAtiva ? "Prazo estendido" : "A vencer"}</span>`;

          return `
            <div class="bg-soft-bg border border-soft-divider rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div class="min-w-0 space-y-0.5">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="text-xs font-bold text-soft-ink">${escaparHtml(ev.ceg)}</span>
                  <span class="text-[10px] font-bold text-soft-muted bg-white border border-soft-border px-2 py-0.5 rounded-full">${escaparHtml(ev.cegTipo)}</span>
                  ${badge}
                </div>
                <p class="text-[11px] font-semibold text-soft-muted">${escaparHtml(ev.categoria)} • <strong class="text-soft-ink">${escaparHtml(ev.valor)}</strong></p>
              </div>
              ${!ev.pago ? `
                <button type="button" onclick="abrirModalPagamento()" class="btn-interactive text-[11px] font-bold bg-soft-pink text-white px-3.5 py-1.5 rounded-full shadow-soft-btn cursor-pointer shrink-0">
                  Pagar
                </button>` : ``}
            </div>`;
        }).join("")}
      </div>`;
  }

  /* ==========================================
     ABA 3: CONFIGURAÇÕES DA CONTA & UPLOADS
     ========================================== */
  function preencherFormularioConfig() {
    const conta = BigHugAuth.getConta();
    if (!conta) return;
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ""; };
    setVal("pfCfgNome", conta.nome);
    setVal("pfCfgWhatsapp", conta.whatsapp);
    setVal("pfCfgBio", (conta.perfil && conta.perfil.bio) || "");
    setVal("pfCfgTema", (conta.perfil && conta.perfil.temaCor) || "pink");
    setVal("pfCfgEmailAtual", conta.email);
    const hBadge = document.getElementById("pfCfgHandleTravado");
    if (hBadge) hBadge.textContent = "@" + (conta.handleOficial || "");
    renderizarSeletorTemas((conta.perfil && conta.perfil.temaCor) || "pink");
  }

  async function salvarDadosPerfil(evt) {
    if (evt) evt.preventDefault();
    const token = BigHugAuth.getToken();
    if (!token) return;

    const nome = (document.getElementById("pfCfgNome")?.value || "").trim();
    const whatsapp = (document.getElementById("pfCfgWhatsapp")?.value || "").trim();
    const bio = (document.getElementById("pfCfgBio")?.value || "").trim();
    const temaCor = (document.getElementById("pfCfgTema")?.value || "pink").trim();
    const btn = document.getElementById("btnPfSalvarPerfil");

    if (btn) { btn.disabled = true; btn.textContent = "Salvando..."; }

    try {
      const res = await BigHugAuth.postHub({
        action: "contaAtualizarPerfil",
        userToken: token,
        nome,
        whatsapp,
        bio,
        temaCor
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
      if (btn) { btn.disabled = false; btn.textContent = "Salvar alterações do perfil"; }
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

    if (btn) { btn.disabled = true; btn.textContent = "Alterando senha..."; }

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

  function dispararUploadImagem(tipo) {
    SoundFX.play("click");
    const input = document.getElementById(tipo === "banner" ? "pfInputBanner" : "pfInputAvatar");
    if (input) {
      input.value = "";
      input.click();
    }
  }

  async function processarUploadImagem(input, tipo) {
    const file = input && input.files && input.files[0];
    if (!file) return;

    const tiposPermitidos = ["image/jpeg", "image/png", "image/webp"];
    if (!tiposPermitidos.includes(file.type)) {
      SoundFX.play("error");
      mostrarToast("Formato inválido. Envie apenas JPG, PNG ou WebP.", "erro");
      return;
    }

    const maxBytes = tipo === "banner" ? (4 * 1024 * 1024) : (2 * 1024 * 1024);
    if (file.size > maxBytes) {
      SoundFX.play("error");
      mostrarToast(`Imagem muito grande. Limite: ${tipo === "banner" ? "4 MB" : "2 MB"}.`, "erro");
      return;
    }

    mostrarToast(`Enviando ${tipo === "banner" ? "banner" : "foto de perfil"}...`, "aviso");

    const reader = new FileReader();
    reader.onload = async (e) => {
      const base64 = String(e.target.result || "").split(",")[1];
      if (!base64) return;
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
          mostrarToast(res.erro || "Erro ao enviar imagem.", "erro");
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
        SoundFX.play("success");
        mostrarToast(`${tipo === "banner" ? "Banner" : "Foto de perfil"} atualizado!`, "sucesso");
      } catch (err) {
        SoundFX.play("error");
        mostrarToast("Erro ao enviar imagem: " + err.message, "erro");
      }
    };
    reader.readAsDataURL(file);
  }

  return {
    abrir,
    fecharSeAberto,
    isAberto,
    trocarAba,
    carregarMinhasClaims,
    selecionarTemaPreview,
    navegarMes,
    irParaHojeCalendario,
    selecionarDiaCalendario,
    salvarDadosPerfil,
    alterarEmail,
    alterarSenha,
    dispararUploadImagem,
    processarUploadImagem
  };
})();
