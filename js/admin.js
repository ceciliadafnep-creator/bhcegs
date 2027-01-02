/* Painel Administrativo BigHug CEGs (Soft Kawaii + Minimal Cute)
- - Autenticação individual (usuário + senha SHA-256) validada no Hub (Internacionais)
- - Tokens temporários salvos apenas em sessionStorage (nunca salva senha)
 */
const AdminPanel = (() => {
  const KEY_TOK_INTER = "bh_adm_tok_inter";
  const KEY_TOK_NAC = "bh_adm_tok_nac";
  const KEY_ADMIN_NAME = "bh_adm_name";
  const KEY_ADMIN_PERMS = "bh_adm_perms";
  const KEY_ADMIN_SUPER = "bh_adm_super";
  const KEY_ADMIN_MODO = "bh_adm_modo";
  const TODAS_ABAS_ADMIN = [
    "comprovantes", "inadimplencia", "consultar", "masterlist", "claims", "sobras",
    "repasses-joiners", "repasses", "usuarios", "equipe", "logs", "acessos"
  ];
  let acessosStaffCache = [];
  let contasNormaisStaffCache = [];

  function getPermissoesAdmin() {
    try {
      const raw = sessionStorage.getItem(KEY_ADMIN_PERMS);
      if (!raw) return ["*"];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) && arr.length ? arr : ["*"];
    } catch (e) {
      return ["*"];
    }
  }

  function temPermissaoAba(aba) {
    const perms = getPermissoesAdmin();
    if (perms.includes("*")) return true;
    return perms.includes(aba);
  }

  function obterAbasPermitidas() {
    const perms = getPermissoesAdmin();
    if (perms.includes("*")) return TODAS_ABAS_ADMIN.slice();
    const validas = TODAS_ABAS_ADMIN.filter(a => perms.includes(a));
    return validas.length ? validas : ["comprovantes"];
  }

  function aplicarPermissoesUI() {
    const permitidas = obterAbasPermitidas();
    TODAS_ABAS_ADMIN.forEach(a => {
      const btn = document.getElementById(`adm-tab-${a}`);
      if (btn) btn.classList.toggle("hidden", !permitidas.includes(a));
    });

    document.querySelectorAll("#painelAdmin .adm-nav-group").forEach(grp => {
      const visiveis = grp.querySelectorAll(".adm-nav-btn:not(.hidden)").length;
      grp.classList.toggle("hidden", visiveis === 0);
    });

    const selMob = document.getElementById("admMobileNavSelect");
    if (selMob) {
      selMob.querySelectorAll("option").forEach(opt => {
        const ok = permitidas.includes(opt.value);
        opt.hidden = !ok;
        opt.disabled = !ok;
      });
      selMob.querySelectorAll("optgroup").forEach(og => {
        const vis = og.querySelectorAll("option:not([disabled])").length;
        og.hidden = vis === 0;
      });
    }

    if (!permitidas.includes(abaAtual)) {
      abaAtual = permitidas[0];
    }
  }

  let abaAtual = "comprovantes";
  let statusComprovanteAtual = "Pendentes";
  let filtroStatusRepasse = "Todos";
  let filtroStatusSobras = "Ativo";
  let filtroStatusRepassesJoiners = "Pendente";

  let comprovantesCache = [];
  let cegsCache = { nacional: [], inter: [] };
  let equipeCache = [];
  let repassesCache = [];
  let sobrasCache = [];
  let repassesJoinersCache = [];
  let confirmCallback = null;

  /* Estado do seletor visual de CEGs no cadastro de Sobras */
  let sobraCegTipoFiltro = "todos";
  let sobraCegBusca = "";
  let sobraCegSelecionada = null; // { tipo: 'nacional'|'inter', nome: '...' }

  /* Estado do modal de aprovação/edição de Repasse de Joiner */
  let rjModalModo = "aprovar"; // 'aprovar' | 'editar'
  let rjModalAnuncioId = "";

  /* Estado do modal de confirmação automática de Repasse */
  let repasseConfirmIdAtual = "";

  function getTokenInter() { return sessionStorage.getItem(KEY_TOK_INTER) || ""; }
  function getTokenNac() { return sessionStorage.getItem(KEY_TOK_NAC) || ""; }
  function getAdminName() { return sessionStorage.getItem(KEY_ADMIN_NAME) || "Admin"; }
  function isSuperAdmin() { return sessionStorage.getItem(KEY_ADMIN_SUPER) === "1"; }
  function getModoSessao() { return sessionStorage.getItem(KEY_ADMIN_MODO) || "legada"; }
  function isLogado() { return Boolean(getTokenInter() && getTokenNac()); }

  function limparSessao() {
    sessionStorage.removeItem(KEY_TOK_INTER);
    sessionStorage.removeItem(KEY_TOK_NAC);
    sessionStorage.removeItem(KEY_ADMIN_NAME);
    sessionStorage.removeItem(KEY_ADMIN_PERMS);
    sessionStorage.removeItem(KEY_ADMIN_SUPER);
    sessionStorage.removeItem(KEY_ADMIN_MODO);
  }

  function escaparHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escaparJs(str) {
    return String(str || "")
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/"/g, '\\"')
      .replace(/\n/g, "\\n")
      .replace(/\r/g, "");
  }

  function normalizarBusca(str) {
    return String(str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function gerarLinkWpp(numero) {
    let dig = String(numero || "").replace(/\D/g, "");
    if (!dig) return "";
    if (dig.length <= 11 && !dig.startsWith("55")) dig = "55" + dig;
    return `https://wa.me/${dig}`;
  }

  function formatarWhatsappInput(input) {
    if (!input) return;
    let d = String(input.value || "").replace(/\D/g, "").slice(0, 11);
    if (d.length > 6) input.value = `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
    else if (d.length > 2) input.value = `(${d.slice(0, 2)}) ${d.slice(2)}`;
    else if (d.length > 0) input.value = `(${d}`;
    else input.value = "";
  }

  async function postApi(url, payload) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    });
    const txt = await res.text();
    let json;
    try { json = JSON.parse(txt); } catch (e) { throw new Error("Resposta inválida do servidor."); }
    if (json.authError) {
      limparSessao();
      mostrarToast("Sessão expirada. Faça login novamente.", "aviso");
      fecharPainelParaInicio();
      abrirModalSuave("modalAdminLogin");
      throw new Error("Sessão expirada");
    }
    return json;
  }

  function lerArquivoBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(String(e.target.result).split(",")[1]);
      reader.onerror = () => reject(new Error("Erro ao ler arquivo."));
      reader.readAsDataURL(file);
    });
  }

  async function garantirCegsCarregadas() {
    const promessas = [];
    if (cegsCache.nacional.length === 0) {
      promessas.push(
        postApi(API_URL_NACIONAL, { action: "adminListarCegs", token: getTokenNac() })
          .then(r => { cegsCache.nacional = r.cegs || []; })
          .catch(() => { cegsCache.nacional = []; })
      );
    }
    if (cegsCache.inter.length === 0) {
      promessas.push(
        postApi(API_URL_INTER, { action: "adminListarCegs", token: getTokenInter() })
          .then(r => { cegsCache.inter = r.cegs || []; })
          .catch(() => { cegsCache.inter = []; })
      );
    }
    if (promessas.length > 0) await Promise.all(promessas);
  }

  /* ==========================================
     ACESSO, LOGIN & LOGOUT
     ========================================== */
  async function verificarAcessoVinculadoUI() {
    const btns = [
      document.getElementById("heroBtnPainelAdmin"),
      document.getElementById("pfBtnPainelAdmin")
    ].filter(Boolean);

    if (typeof BigHugAuth === "undefined" || !BigHugAuth.isLogado()) {
      btns.forEach(b => b.classList.add("hidden"));
      return false;
    }

    try {
      const resp = await fetch(API_URL_INTER, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "contaObterSessao",
          userToken: BigHugAuth.getToken()
        })
      });
      const res = JSON.parse(await resp.text());
      const autorizado = Boolean(res && res.sucesso && res.acessoAdmin && res.acessoAdmin.autorizado);
      btns.forEach(b => b.classList.toggle("hidden", !autorizado));
      return autorizado;
    } catch (e) {
      return false;
    }
  }

  async function abrir() {
    SoundFX.play("click");
    if (isLogado()) {
      mostrarTelaPainel();
      return;
    }

    // Se estiver logada na conta normal, tenta entrar diretamente via vínculo administrativo no backend
    if (typeof BigHugAuth !== "undefined" && BigHugAuth.isLogado()) {
      try {
        const resVinc = await postApi(API_URL_INTER, {
          action: "adminSessaoPorConta",
          userToken: BigHugAuth.getToken()
        });
        if (resVinc && resVinc.sucesso && resVinc.token) {
          sessionStorage.setItem(KEY_TOK_INTER, resVinc.token);
          sessionStorage.setItem(KEY_TOK_NAC, resVinc.token);
          sessionStorage.setItem(KEY_ADMIN_NAME, resVinc.admin || "Admin");
          sessionStorage.setItem(KEY_ADMIN_PERMS, JSON.stringify(Array.isArray(resVinc.permissoes) ? resVinc.permissoes : ["*"]));
          sessionStorage.setItem(KEY_ADMIN_SUPER, resVinc.superAdmin ? "1" : "0");
          sessionStorage.setItem(KEY_ADMIN_MODO, "vinculada");
          SoundFX.play("success");
          mostrarToast(`Bem-vinda ao Painel, ${resVinc.admin || "Admin"}!`, "sucesso");
          mostrarTelaPainel();
          return;
        }
      } catch (e) {
        // Sem vínculo ativo -> cai no login legado abaixo
      }
    }

    const passEl = document.getElementById("adminLoginPass");
    const errEl = document.getElementById("adminLoginErro");
    if (passEl) passEl.value = "";
    if (errEl) errEl.classList.add("hidden");
    abrirModalSuave("modalAdminLogin");
    setTimeout(() => document.getElementById("adminLoginNome")?.focus(), 200);
  }

  function irParaMeuPerfil() {
    SoundFX.play("click");
    if (typeof desmontarResultadosDoAdmin === "function") desmontarResultadosDoAdmin();
    document.body.classList.remove("admin-mode");
    document.getElementById("painelAdmin")?.classList.add("hidden");
    if (typeof BigHugAuth !== "undefined" && typeof BigHugAuth.acessarPerfil === "function") {
      BigHugAuth.acessarPerfil();
    }
  }

  async function fazerLogin(evt) {
    if (evt) evt.preventDefault();
    const usuario = (document.getElementById("adminLoginNome")?.value || "").trim();
    const password = document.getElementById("adminLoginPass")?.value || "";
    const btn = document.getElementById("btnAdminEntrar");
    const errEl = document.getElementById("adminLoginErro");

    if (!usuario || !password) {
      SoundFX.play("error");
      acionarShake(document.querySelector("#modalAdminLogin .modal-panel"));
      return;
    }

    if (errEl) errEl.classList.add("hidden");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Verificando...";
    }

    try {
      const resInter = await postApi(API_URL_INTER, { action: "adminLogin", usuario, password });
      if (!resInter.sucesso) throw new Error(resInter.erro || "Usuário ou senha incorretos.");

      sessionStorage.setItem(KEY_TOK_INTER, resInter.token);
      sessionStorage.setItem(KEY_TOK_NAC, resInter.token);
      sessionStorage.setItem(KEY_ADMIN_NAME, resInter.admin || usuario);
      sessionStorage.setItem(KEY_ADMIN_PERMS, JSON.stringify(Array.isArray(resInter.permissoes) ? resInter.permissoes : ["*"]));
      sessionStorage.setItem(KEY_ADMIN_SUPER, resInter.superAdmin ? "1" : "0");
      sessionStorage.setItem(KEY_ADMIN_MODO, "legada");

      SoundFX.play("success");
      fecharModalSuave("modalAdminLogin");
      mostrarToast(`Bem-vinda, ${resInter.admin || usuario}!`, "sucesso");
      setTimeout(() => mostrarTelaPainel(), 240);
    } catch (err) {
      SoundFX.play("error");
      if (errEl) {
        errEl.textContent = err.message || "Não foi possível entrar.";
        errEl.classList.remove("hidden");
      }
      acionarShake(document.querySelector("#modalAdminLogin .modal-panel"));
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Entrar no Painel";
      }
    }
  }

  function sair() {
    limparSessao();
    SoundFX.play("back");
    mostrarToast("Sessão administrativa encerrada.", "aviso");
    fecharPainelParaInicio();
  }

  let origDomAnchors = null;

  function montarResultadosNoAdmin() {
    const mount = document.getElementById("admConsultarResultadosMount");
    const painelResumo = document.getElementById("painelResumo");
    const resultados = document.getElementById("resultados");
    const paginacao = document.getElementById("paginacaoContainer");
    if (!mount || !painelResumo || !resultados || !paginacao) return;

    if (!origDomAnchors) {
      origDomAnchors = {
        painelResumo: { parent: painelResumo.parentNode, next: painelResumo.nextSibling },
        resultados: { parent: resultados.parentNode, next: resultados.nextSibling },
        paginacao: { parent: paginacao.parentNode, next: paginacao.nextSibling }
      };
    }

    if (painelResumo.parentNode !== mount) mount.appendChild(painelResumo);
    if (resultados.parentNode !== mount) mount.appendChild(resultados);
    if (paginacao.parentNode !== mount) mount.appendChild(paginacao);
  }

  function restaurarResultadosParaHome() {
    if (!origDomAnchors) return;
    ["painelResumo", "resultados", "paginacaoContainer"].forEach(id => {
      const key = id === "paginacaoContainer" ? "paginacao" : id;
      const el = document.getElementById(id);
      const anc = origDomAnchors[key];
      if (el && anc && anc.parent && el.parentNode !== anc.parent) {
        anc.parent.insertBefore(el, anc.next || null);
      }
    });
  }

  function fecharPainelParaInicio() {
    restaurarResultadosParaHome();
    document.body.classList.remove("admin-mode", "perfil-mode");
    const painel = document.getElementById("painelAdmin");
    if (painel) painel.classList.add("hidden");
    voltarParaInicio();
  }

  function verSite() {
    fecharPainelParaInicio();
  }

  async function mostrarTelaPainel() {
    ["heroSection", "estadoInicial", "paginaInterna", "barraVoltarResultados", "painelResumo", "paginacaoContainer", "loading"]
      .forEach(id => document.getElementById(id)?.classList.add("hidden"));
    const resDiv = document.getElementById("resultados");
    if (resDiv) resDiv.innerHTML = "";

    document.body.classList.add("admin-mode");
    const painel = document.getElementById("painelAdmin");
    const badgeNome = document.getElementById("adminBadgeNome");
    if (badgeNome) badgeNome.textContent = getAdminName();
    if (painel) painel.classList.remove("hidden", "is-leaving");

    const btnMeuPerfil = document.getElementById("btnAdmMeuPerfil");
    if (btnMeuPerfil) btnMeuPerfil.classList.toggle("hidden", !(typeof BigHugAuth !== "undefined" && BigHugAuth.isLogado()));
    aplicarPermissoesUI();
    window.scrollTo({ top: 0, behavior: prefereMovimentoReduzido() ? "auto" : "smooth" });
    trocarAba(abaAtual, true);
  }

  /* ==========================================
     MODAL DE CONFIRMAÇÃO
     ========================================== */
  function pedirConfirmacao({ titulo, mensagem, textoBotao = "Confirmar", perigoso = false, onConfirm }) {
    document.getElementById("adminConfirmTitulo").textContent = titulo;
    document.getElementById("adminConfirmMsg").textContent = mensagem;
    const btnOk = document.getElementById("btnAdminConfirmOk");
    btnOk.textContent = textoBotao;
    btnOk.className = perigoso
      ? "btn-interactive w-full bg-soft-pink-deep hover:bg-rose-700 text-white font-display font-medium py-2.5 rounded-2xl cursor-pointer text-sm"
      : "btn-interactive btn-sheen w-full bg-soft-pink hover:bg-soft-pink-hover text-white font-display font-medium py-2.5 rounded-2xl shadow-soft-btn cursor-pointer text-sm";

    confirmCallback = onConfirm;
    abrirModalSuave("modalAdminConfirm");
  }

  function executarConfirmacao() {
    const fn = confirmCallback;
    confirmCallback = null;
    fecharModalSuave("modalAdminConfirm");
    if (typeof fn === "function") fn();
  }

  /* ==========================================
     NAVEGAÇÃO ENTRE ABAS DO PAINEL
     ========================================== */
  const META_ABAS = {
    comprovantes: { titulo: "Comprovantes", sub: "Aprove ou rejeite comprovantes enviados pelas joiners" },
    inadimplencia: { titulo: "Inadimplência", sub: "Multas, extensões de prazo, cobranças manuais e lotes" },
    consultar: { titulo: "Consultar @", sub: "Consulte todas as Claims, valores, prazos e envios de qualquer @" },
    masterlist: { titulo: "Masterlist", sub: "Edite pagamentos, prazos, participantes e fotos dos sets" },
    claims: { titulo: "Claims", sub: "Cadastre sets com horário programado e acompanhe a ordem de chegada" },
    sobras: { titulo: "Sobras de CEGs", sub: "Publique e gerencie sobras oficiais na Lojinha BigHug" },
    "repasses-joiners": { titulo: "Lojinha Bighug - Joiners", sub: "Modere e publique anúncios de repasses enviados por joiners" },
    repasses: { titulo: "Repasses", sub: "Analise e efetive transferências combinadas nas planilhas" },
    usuarios: { titulo: "Usuários cadastrados", sub: "Gerencie contas, recuperações administrativas e @ oficiais" },
    equipe: { titulo: "Nossa equipe", sub: "Gerencie os integrantes exibidos na página pública da equipe" },
    logs: { titulo: "Histórico", sub: "Registro de auditoria das ações realizadas no painel" },
    acessos: { titulo: "Acessos da Staff", sub: "Gerencie usuários e senhas da equipe administrativa" }
  };

  let admConsultaCarregada = false;
  let admUsuariosCache = [];
  let admUsuariosStatusFiltro = "Todos";
  let admUsuariosBusca = "";
  let admRecUserId = "";
  let admRecHandle = "";
  let admCorrUserId = "";

  function trocarAba(aba, silencioso = false) {
    if (!silencioso) SoundFX.play("filter");
    const abas = TODAS_ABAS_ADMIN;
    const permitidas = obterAbasPermitidas();
    if (!abas.includes(aba) || !permitidas.includes(aba)) {
      aba = permitidas[0];
    }
    abaAtual = aba;

    abas.forEach(a => {
      const btn = document.getElementById(`adm-tab-${a}`);
      const sec = document.getElementById(`adm-sec-${a}`);
      const ativo = a === aba;
      if (btn) btn.classList.toggle("is-active", ativo);
      if (sec) sec.classList.toggle("hidden", !ativo);
    });

    const selMob = document.getElementById("admMobileNavSelect");
    if (selMob && selMob.value !== aba) selMob.value = aba;

    const meta = META_ABAS[aba] || META_ABAS.comprovantes;
    const tEl = document.getElementById("admSecaoTitulo");
    const sEl = document.getElementById("admSecaoSub");
    if (tEl) tEl.textContent = meta.titulo;
    if (sEl) sEl.textContent = meta.sub;

    // Controla exibição dos resultados da aba "Consultar @"
    const painelResumo = document.getElementById("painelResumo");
    const resultados = document.getElementById("resultados");
    const paginacao = document.getElementById("paginacaoContainer");
    const mostrarResultados = (aba === "consultar") && admConsultaCarregada && Array.isArray(cacheDados) && cacheDados.length > 0;

    if (aba === "consultar") montarResultadosNoAdmin();
    else restaurarResultadosParaHome();

    document.body.classList.toggle("perfil-mode", aba === "consultar");
    if (painelResumo) painelResumo.classList.toggle("hidden", !mostrarResultados);
    if (resultados) resultados.classList.toggle("hidden", aba !== "consultar");
    if (paginacao && !mostrarResultados) paginacao.classList.add("hidden");
    else if (mostrarResultados && typeof renderizarPaginacao === "function") renderizarPaginacao();

    if (aba === "comprovantes") carregarComprovantes(statusComprovanteAtual);
    else if (aba === "inadimplencia" && typeof AdminInadimplencia !== "undefined") AdminInadimplencia.inicializar();
    else if (aba === "masterlist" && typeof AdminMasterlist !== "undefined") AdminMasterlist.inicializar();
    else if (aba === "claims" && typeof AdminClaims !== "undefined") AdminClaims.inicializar();
    else if (aba === "sobras") inicializarAbaSobras();
    else if (aba === "repasses-joiners") carregarRepassesJoinersAdmin();
    else if (aba === "repasses") carregarRepassesAdmin();
    else if (aba === "usuarios") carregarUsuariosCadastrados();
    else if (aba === "equipe") carregarEquipeAdmin();
    else if (aba === "logs") carregarLogsAdmin();
    else if (aba === "acessos") carregarUsuariosAdmin();
  }

  /* ==========================================
     1. COMPROVANTES DE PAGAMENTO
     ========================================== */
  async function carregarComprovantes(status = "Pendentes") {
    statusComprovanteAtual = status;
    ["Pendentes", "Aprovados", "Rejeitados"].forEach(st => {
      const b = document.getElementById(`adm-comp-st-${st}`);
      if (!b) return;
      b.className = st === status
        ? "text-xs font-bold px-3.5 py-1.5 rounded-full bg-soft-pink text-white shadow-soft-btn cursor-pointer"
        : "text-xs font-bold px-3.5 py-1.5 rounded-full bg-soft-bg text-soft-muted hover:bg-soft-pink-soft border border-soft-border cursor-pointer";
    });

    const listaEl = document.getElementById("admListaComprovantes");
    listaEl.innerHTML = `<div class="p-8 text-center text-xs font-semibold text-soft-muted">Carregando comprovantes (${status})...</div>`;

    try {
      const res = await postApi(API_URL_INTER, {
        action: "adminListarComprovantes",
        token: getTokenInter(),
        status
      });
      comprovantesCache = res.comprovantes || [];

      if (comprovantesCache.length === 0) {
        listaEl.innerHTML = `<div class="p-8 text-center text-xs font-semibold text-soft-muted bg-soft-bg rounded-2xl border border-soft-divider">Nenhum comprovante em <strong>${status}</strong>.</div>`;
        return;
      }

      listaEl.innerHTML = comprovantesCache.map((c, idx) => {
        const itensHtml = c.itens && c.itens.length > 0
          ? c.itens.map(it => `<span class="inline-block text-[11px] font-bold bg-soft-pink-soft text-soft-pink-deep border border-soft-pink-border px-2.5 py-0.5 rounded-full">${it.texto}</span>`).join(" ")
          : `<span class="text-[11px] text-soft-muted">${c.nome}</span>`;

        const botoesAcao = status === "Pendentes" ? `
          <button type="button" data-ripple onclick="AdminPanel.aprovarComprovante(${idx})" class="btn-interactive inline-flex items-center gap-1 bg-soft-mint hover:bg-soft-mint-deep text-white text-xs font-bold px-3.5 py-2 rounded-full cursor-pointer">
            <span>Aprovar e Dar Baixa</span>
          </button>
          <button type="button" data-ripple onclick="AdminPanel.rejeitarComprovante(${idx})" class="btn-interactive inline-flex items-center gap-1 bg-soft-pink-soft hover:bg-soft-pink text-soft-pink-deep hover:text-white border border-soft-pink-border text-xs font-bold px-3.5 py-2 rounded-full cursor-pointer">
            <span>Rejeitar</span>
          </button>` : ``;

        return `
          <div class="bg-white rounded-2xl border border-soft-border p-4 flex flex-col gap-3 shadow-card">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="font-display text-base font-semibold text-soft-ink truncate">${c.joiner || "Joiner não identificado"}</p>
                <p class="text-[11px] text-soft-faint font-semibold">${c.dataCriacao} ${c.valor ? "• <strong class='text-soft-pink-deep'>" + c.valor + "</strong>" : ""}</p>
              </div>
              <button type="button" data-ripple onclick="AdminPanel.visualizarComprovante('${c.id}')" class="btn-interactive text-xs font-bold text-soft-blue-deep bg-soft-blue-soft hover:bg-soft-blue-pastel/60 border border-soft-blue-border px-3 py-1.5 rounded-full cursor-pointer shrink-0">
                Ver Arquivo
              </button>
            </div>
            <div class="flex flex-wrap gap-1.5">${itensHtml}</div>
            ${botoesAcao ? `<div class="pt-2.5 border-t border-soft-divider flex flex-wrap gap-2">${botoesAcao}</div>` : ``}
          </div>`;
      }).join("");
    } catch (err) {
      if (err.message !== "Sessão expirada") {
        listaEl.innerHTML = `<div class="p-6 text-center text-xs font-bold text-soft-pink-deep">Erro ao carregar comprovantes: ${err.message}</div>`;
      }
    }
  }

  async function visualizarComprovante(fileId) {
    SoundFX.play("click");
    const box = document.getElementById("conteudoVerComprovante");
    const tit = document.getElementById("tituloVerComprovante");
    tit.textContent = "Carregando comprovante...";
    box.innerHTML = `<div class="py-12 text-center text-xs font-semibold text-soft-muted">Abrindo arquivo do Drive...</div>`;
    abrirModalSuave("modalVerComprovante");

    try {
      const res = await postApi(API_URL_INTER, {
        action: "adminVerComprovante",
        token: getTokenInter(),
        fileId
      });
      if (!res.sucesso) throw new Error(res.erro || "Erro ao abrir arquivo.");

      tit.textContent = res.nome;
      const dataUrl = `data:${res.mimeType};base64,${res.base64}`;
      if (String(res.mimeType).indexOf("pdf") !== -1) {
        box.innerHTML = `<iframe src="${dataUrl}" class="w-full h-[70vh] rounded-2xl border border-soft-border bg-white"></iframe>`;
      } else {
        box.innerHTML = `<img src="${dataUrl}" alt="${res.nome}" class="max-w-full max-h-[70vh] mx-auto rounded-2xl object-contain shadow-card">`;
      }
    } catch (err) {
      box.innerHTML = `<div class="py-10 text-center text-xs font-bold text-soft-pink-deep">Erro: ${err.message}</div>`;
    }
  }

  function aprovarComprovante(idx) {
    const comp = comprovantesCache[idx];
    if (!comp) return;
    const resumo = comp.itens.map(i => i.texto).join(", ") || comp.nome;

    pedirConfirmacao({
      titulo: "Aprovar comprovante?",
      mensagem: `Isso vai marcar como pago na planilha (${resumo}) para ${comp.joiner} e mover o arquivo para a pasta Aprovados.`,
      textoBotao: "Sim, aprovar e dar baixa",
      onConfirm: async () => {
        try {
          let baixasOk = 0;
          let naoEncontrados = [];

          for (const it of comp.itens) {
            if (/COB-\d{6}/i.test(it.texto)) {
              naoEncontrados.push(`${it.texto} (cobrança manual: dar baixa na aba Inadimplência)`);
              continue;
            }
            if (!it.ceg || !it.parcela) continue;
            const rNac = await postApi(API_URL_NACIONAL, {
              action: "adminMarcarPagamento",
              token: getTokenNac(),
              joiner: comp.joiner,
              ceg: it.ceg,
              parcela: it.parcela
            });
            if (rNac.sucesso && rNac.resultado && rNac.resultado.encontrado) {
              baixasOk += rNac.resultado.atualizadas || 1;
              continue;
            }

            const rInter = await postApi(API_URL_INTER, {
              action: "adminMarcarPagamento",
              token: getTokenInter(),
              joiner: comp.joiner,
              ceg: it.ceg,
              parcela: it.parcela
            });
            if (rInter.sucesso && rInter.resultado && rInter.resultado.encontrado) {
              baixasOk += rInter.resultado.atualizadas || 1;
            } else {
              naoEncontrados.push(it.texto);
            }
          }

          const detalhes = `Baixas na planilha: ${baixasOk}` + (naoEncontrados.length ? ` | Não localizados: ${naoEncontrados.join(", ")}` : "");
          await postApi(API_URL_INTER, {
            action: "adminMoverComprovante",
            token: getTokenInter(),
            fileId: comp.id,
            destino: "Aprovados",
            detalhes
          });

          SoundFX.play("success");
          if (naoEncontrados.length > 0) {
            mostrarToast(`Aprovado (${baixasOk} baixa(s)). Confira manualmente: ${naoEncontrados.join(", ")}`, "aviso");
          } else {
            mostrarToast(`Comprovante aprovado! ${baixasOk} pagamento(s) marcado(s) na planilha.`, "sucesso");
          }
          carregarComprovantes(statusComprovanteAtual);
        } catch (err) {
          SoundFX.play("error");
          mostrarToast("Erro ao aprovar: " + err.message, "erro");
        }
      }
    });
  }

  function rejeitarComprovante(idx) {
    const comp = comprovantesCache[idx];
    if (!comp) return;
    pedirConfirmacao({
      titulo: "Rejeitar comprovante?",
      mensagem: `O arquivo de ${comp.joiner} será movido para a pasta Rejeitados (sem excluir o histórico) e nenhum pagamento será alterado na planilha.`,
      textoBotao: "Sim, rejeitar",
      perigoso: true,
      onConfirm: async () => {
        try {
          await postApi(API_URL_INTER, {
            action: "adminMoverComprovante",
            token: getTokenInter(),
            fileId: comp.id,
            destino: "Rejeitados",
            detalhes: "Rejeitado via painel"
          });
          SoundFX.play("click");
          mostrarToast("Comprovante movido para Rejeitados.", "aviso");
          carregarComprovantes(statusComprovanteAtual);
        } catch (err) {
          SoundFX.play("error");
          mostrarToast("Erro ao rejeitar: " + err.message, "erro");
        }
      }
    });
  }

  /* ==========================================
     2. FOTOS DAS CEGs (LEGADO — SUBSTITUÍDO POR AdminMasterlist)
     ========================================== */
  async function inicializarAbaFotos() {
    const tipo = document.getElementById("admFotoTipo")?.value || "nacional";
    const select = document.getElementById("admFotoCegSelect");
    if (!select) return;

    if (cegsCache[tipo].length === 0) {
      select.innerHTML = `<option value="">Carregando CEGs...</option>`;
      try {
        const url = tipo === "inter" ? API_URL_INTER : API_URL_NACIONAL;
        const tok = tipo === "inter" ? getTokenInter() : getTokenNac();
        const res = await postApi(url, { action: "adminListarCegs", token: tok });
        cegsCache[tipo] = res.cegs || [];
      } catch (e) {
        cegsCache[tipo] = [];
      }
    }

    select.innerHTML = `<option value="">Selecione uma CEG...</option>` +
      cegsCache[tipo].map(c => `<option value="${c.replace(/"/g, '&quot;')}">${c}</option>`).join("");
    document.getElementById("admListaFotosCeg").innerHTML = `<div class="col-span-full p-6 text-center text-xs text-soft-muted">Selecione uma CEG para ver ou adicionar fotos.</div>`;
  }

  async function carregarFotosCegAdmin() {
    const tipo = document.getElementById("admFotoTipo").value;
    const ceg = document.getElementById("admFotoCegSelect").value;
    const grid = document.getElementById("admListaFotosCeg");
    if (!ceg) {
      grid.innerHTML = `<div class="col-span-full p-6 text-center text-xs text-soft-muted">Selecione uma CEG acima.</div>`;
      return;
    }

    grid.innerHTML = `<div class="col-span-full p-6 text-center text-xs text-soft-muted">Carregando fotos de ${ceg}...</div>`;
    try {
      const url = tipo === "inter" ? API_URL_INTER : API_URL_NACIONAL;
      const tok = tipo === "inter" ? getTokenInter() : getTokenNac();
      const res = await postApi(url, { action: "adminListarFotosCeg", token: tok, ceg });
      const fotos = res.fotos || [];

      if (fotos.length === 0) {
        grid.innerHTML = `<div class="col-span-full p-6 text-center text-xs text-soft-muted bg-soft-bg rounded-2xl border border-soft-divider">Nenhuma foto cadastrada ainda nesta CEG.</div>`;
        return;
      }

      grid.innerHTML = fotos.map(f => `
        <div class="bg-white rounded-2xl border border-soft-border p-3 flex flex-col gap-2 shadow-card">
          <img src="${f.url}" alt="${f.nome}" class="w-full h-36 object-cover rounded-xl bg-soft-bg">
          <p class="text-xs font-bold text-soft-ink truncate" title="${f.nome}">${f.nome}</p>
          ${f.subpasta ? `<span class="text-[10px] font-bold text-soft-lilac-deep bg-soft-lilac-soft px-2 py-0.5 rounded-full self-start">${f.subpasta}</span>` : ``}
          <div class="flex gap-1.5 pt-1">
            <button type="button" onclick="AdminPanel.renomearFotoCeg('${f.id}', '${f.nome.replace(/'/g, "\\'")}')" class="flex-1 text-[11px] font-bold bg-soft-blue-soft text-soft-blue-deep py-1.5 rounded-xl cursor-pointer">Renomear</button>
            <button type="button" onclick="AdminPanel.excluirFotoCeg('${f.id}', '${f.nome.replace(/'/g, "\\'")}')" class="flex-1 text-[11px] font-bold bg-soft-pink-soft text-soft-pink-deep py-1.5 rounded-xl cursor-pointer">Excluir</button>
          </div>
        </div>`).join("");
    } catch (err) {
      grid.innerHTML = `<div class="col-span-full p-6 text-center text-xs font-bold text-soft-pink-deep">Erro: ${err.message}</div>`;
    }
  }

  async function enviarFotoCeg() {
    const tipo = document.getElementById("admFotoTipo").value;
    const ceg = document.getElementById("admFotoCegSelect").value;
    const userSub = (document.getElementById("admFotoSubpasta").value || "").trim();
    const input = document.getElementById("admFotoArquivo");
    const btn = document.getElementById("btnAdmUploadFoto");

    if (!ceg) { mostrarToast("Selecione uma CEG primeiro.", "aviso"); return; }
    if (!input.files || input.files.length === 0) { mostrarToast("Escolha pelo menos uma foto.", "aviso"); return; }

    btn.disabled = true;
    btn.textContent = "Enviando...";
    try {
      const url = tipo === "inter" ? API_URL_INTER : API_URL_NACIONAL;
      const tok = tipo === "inter" ? getTokenInter() : getTokenNac();

      for (const file of Array.from(input.files)) {
        const base64 = await lerArquivoBase64(file);
        const res = await postApi(url, {
          action: "adminUploadFotoCeg",
          token: tok,
          ceg,
          userSubpasta: userSub,
          fileName: file.name,
          mimeType: file.type || "image/jpeg",
          base64
        });
        if (!res.sucesso) throw new Error(res.erro || "Erro no upload.");
      }

      input.value = "";
      document.getElementById("admFotoSubpasta").value = "";
      SoundFX.play("success");
      mostrarToast("Foto(s) adicionada(s) ao Drive com sucesso!", "sucesso");
      carregarFotosCegAdmin();
    } catch (err) {
      SoundFX.play("error");
      mostrarToast("Erro ao enviar foto: " + err.message, "erro");
    } finally {
      btn.disabled = false;
      btn.textContent = "Enviar Foto(s)";
    }
  }

  async function renomearFotoCeg(fileId, nomeAtual) {
    const novo = prompt("Novo nome para o arquivo:", nomeAtual);
    if (!novo || novo.trim() === nomeAtual) return;
    const tipo = document.getElementById("admFotoTipo").value;
    try {
      const url = tipo === "inter" ? API_URL_INTER : API_URL_NACIONAL;
      const tok = tipo === "inter" ? getTokenInter() : getTokenNac();
      await postApi(url, { action: "adminRenomearFoto", token: tok, fileId, novoNome: novo.trim() });
      SoundFX.play("success");
      mostrarToast("Foto renomeada!", "sucesso");
      carregarFotosCegAdmin();
    } catch (err) {
      mostrarToast("Erro ao renomear: " + err.message, "erro");
    }
  }

  function excluirFotoCeg(fileId, nome) {
    const tipo = document.getElementById("admFotoTipo").value;
    pedirConfirmacao({
      titulo: "Excluir foto?",
      mensagem: `A foto "${nome}" será enviada para a lixeira do Google Drive.`,
      textoBotao: "Excluir foto",
      perigoso: true,
      onConfirm: async () => {
        try {
          const url = tipo === "inter" ? API_URL_INTER : API_URL_NACIONAL;
          const tok = tipo === "inter" ? getTokenInter() : getTokenNac();
          await postApi(url, { action: "adminExcluirFoto", token: tok, fileId });
          SoundFX.play("click");
          mostrarToast("Foto excluída.", "aviso");
          carregarFotosCegAdmin();
        } catch (err) {
          mostrarToast("Erro ao excluir: " + err.message, "erro");
        }
      }
    });
  }

  /* ==========================================
     3. GERENCIAR SOBRAS DE CEGs
     ========================================== */
  async function inicializarAbaSobras() {
    atualizarFiltrosCegSobraUI();
    await Promise.all([garantirCegsCarregadas(), carregarSobrasAdmin()]);
    renderizarGridCegsSobra();
  }

  function filtrarCegSobra(tipo) {
    SoundFX.play("filter");
    sobraCegTipoFiltro = tipo;
    atualizarFiltrosCegSobraUI();
    renderizarGridCegsSobra();
  }

  function buscarCegSobra(valor) {
    sobraCegBusca = String(valor || "");
    renderizarGridCegsSobra();
  }

  function atualizarFiltrosCegSobraUI() {
    ["todos", "nacional", "inter"].forEach(t => {
      const b = document.getElementById(`admSobraCegFiltro-${t}`);
      if (!b) return;
      const ativo = sobraCegTipoFiltro === t;
      b.className = ativo
        ? "text-[11px] font-bold px-3 py-1 rounded-full bg-soft-lilac text-white cursor-pointer"
        : "text-[11px] font-bold px-3 py-1 rounded-full bg-soft-bg text-soft-muted hover:bg-soft-lilac-soft border border-soft-border cursor-pointer";
    });
  }

  function renderizarGridCegsSobra() {
    const grid = document.getElementById("admSobraCegGrid");
    if (!grid) return;

    const todas = [
      ...cegsCache.nacional.map(nome => ({ tipo: "nacional", nome })),
      ...cegsCache.inter.map(nome => ({ tipo: "inter", nome }))
    ].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

    const termo = normalizarBusca(sobraCegBusca.trim());
    const filtradas = todas.filter(c => {
      if (sobraCegTipoFiltro !== "todos" && c.tipo !== sobraCegTipoFiltro) return false;
      if (termo && !normalizarBusca(c.nome).includes(termo)) return false;
      return true;
    });

    if (filtradas.length === 0) {
      grid.innerHTML = `<div class="col-span-full py-5 text-center text-xs text-soft-muted">Nenhuma CEG encontrada.</div>`;
      return;
    }

    grid.innerHTML = filtradas.map(c => {
      const sel = sobraCegSelecionada && sobraCegSelecionada.tipo === c.tipo && sobraCegSelecionada.nome === c.nome;
      const ehInter = c.tipo === "inter";
      const badge = ehInter
        ? `<span class="text-[9px] font-bold text-soft-lilac-deep bg-soft-lilac-soft px-1.5 py-0.5 rounded-full">Inter</span>`
        : `<span class="text-[9px] font-bold text-soft-blue-deep bg-soft-blue-soft px-1.5 py-0.5 rounded-full">Nacional</span>`;
      const nomeEsc = c.nome.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

      return `
        <button
          type="button"
          onclick="AdminPanel.selecionarCegSobra('${c.tipo}', '${nomeEsc}')"
          class="rep-ceg-card text-left p-2.5 rounded-2xl border cursor-pointer flex flex-col gap-1 ${
            sel
              ? "bg-soft-lilac-soft border-soft-lilac ring-2 ring-soft-lilac-pastel/70 shadow-card"
              : "bg-soft-bg/70 hover:bg-white border-soft-border hover:border-soft-lilac-border"
          }">
          <div class="flex items-center justify-between gap-1">
            ${badge}
            ${sel ? `<span class="text-[10px] font-bold text-soft-lilac-deep">✓</span>` : ``}
          </div>
          <span class="text-[11px] font-bold text-soft-ink leading-snug line-clamp-2" title="${escaparHtml(c.nome)}">${escaparHtml(c.nome)}</span>
        </button>`;
    }).join("");
  }

  function selecionarCegSobra(tipo, nome) {
    SoundFX.play("click");
    sobraCegSelecionada = { tipo, nome };
    const badge = document.getElementById("admSobraCegBadge");
    if (badge) {
      badge.innerHTML = `<span class="text-soft-muted">CEG selecionada:</span> <strong class="text-soft-lilac-deep">${escaparHtml(nome)}</strong> <span class="text-[10px] font-bold text-soft-muted">(${tipo === "inter" ? "Internacional" : "Nacional"})</span>`;
    }
    renderizarGridCegsSobra();
  }

  function limparFormSobra() {
    document.getElementById("admSobraId").value = "";
    document.getElementById("admSobraDescricao").value = "";
    document.getElementById("admSobraValor").value = "";
    document.getElementById("admSobraWhatsapp").value = "";
    document.getElementById("admSobraObs").value = "";
    document.getElementById("admSobraFoto").value = "";
    sobraCegSelecionada = null;
    const badge = document.getElementById("admSobraCegBadge");
    if (badge) badge.innerHTML = `<span class="text-soft-faint">Nenhuma CEG selecionada ainda</span>`;
    const avisoFoto = document.getElementById("admSobraFotoHint");
    if (avisoFoto) avisoFoto.textContent = "Obrigatória ao criar um novo anúncio.";
    const btn = document.getElementById("btnAdmSalvarSobra");
    if (btn) btn.textContent = "Publicar Sobra";
    renderizarGridCegsSobra();
  }

  function prepararEdicaoSobra(id) {
    const s = sobrasCache.find(x => x.id === id);
    if (!s) return;
    SoundFX.play("click");
    document.getElementById("admSobraId").value = s.id;
    document.getElementById("admSobraDescricao").value = s.descricao || "";
    document.getElementById("admSobraValor").value = s.valor || "";
    document.getElementById("admSobraWhatsapp").value = s.whatsapp || "";
    document.getElementById("admSobraObs").value = s.observacoes || "";
    document.getElementById("admSobraFoto").value = "";
    selecionarCegSobra(s.cegTipo || "nacional", s.cegNome || "");
    const avisoFoto = document.getElementById("admSobraFotoHint");
    if (avisoFoto) avisoFoto.textContent = "Opcional na edição (envie apenas se quiser trocar a foto atual).";
    const btn = document.getElementById("btnAdmSalvarSobra");
    if (btn) btn.textContent = "Salvar Alterações";
    document.getElementById("admSobraFormCard")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function salvarSobraAdmin() {
    const id = document.getElementById("admSobraId").value;
    const descricao = (document.getElementById("admSobraDescricao").value || "").trim();
    const valor = (document.getElementById("admSobraValor").value || "").trim();
    const whatsapp = (document.getElementById("admSobraWhatsapp").value || "").trim();
    const observacoes = (document.getElementById("admSobraObs").value || "").trim();
    const fotoInput = document.getElementById("admSobraFoto");
    const btn = document.getElementById("btnAdmSalvarSobra");

    if (!sobraCegSelecionada) {
      SoundFX.play("error");
      mostrarToast("Selecione a CEG vinculada no grid.", "aviso");
      return;
    }
    if (!valor || !whatsapp) {
      SoundFX.play("error");
      mostrarToast("Preencha o valor de venda e o WhatsApp de contato.", "aviso");
      return;
    }
    if (!id && (!fotoInput.files || fotoInput.files.length === 0)) {
      SoundFX.play("error");
      mostrarToast("Envie a foto do item para cadastrar a sobra.", "aviso");
      return;
    }

    btn.disabled = true;
    btn.textContent = "Salvando...";
    try {
      const payload = {
        action: "adminSalvarSobra",
        token: getTokenInter(),
        id,
        cegTipo: sobraCegSelecionada.tipo,
        cegNome: sobraCegSelecionada.nome,
        descricao,
        valor,
        whatsapp,
        observacoes
      };

      if (fotoInput.files && fotoInput.files.length > 0) {
        const f = fotoInput.files[0];
        payload.base64 = await lerArquivoBase64(f);
        payload.fileName = f.name;
        payload.mimeType = f.type || "image/jpeg";
      }

      const res = await postApi(API_URL_INTER, payload);
      if (!res.sucesso) throw new Error(res.erro || "Erro ao salvar sobra.");

      sobrasCache = res.sobras || [];
      limparFormSobra();
      SoundFX.play("success");
      mostrarToast(id ? "Sobra atualizada com sucesso!" : "Sobra publicada na lojinha!", "sucesso");
      atualizarBotoesFiltroSobras();
      renderizarSobrasAdmin();
    } catch (err) {
      SoundFX.play("error");
      mostrarToast("Erro: " + err.message, "erro");
    } finally {
      btn.disabled = false;
      btn.textContent = document.getElementById("admSobraId").value ? "Salvar Alterações" : "Publicar Sobra";
    }
  }

  async function carregarSobrasAdmin() {
    const listaEl = document.getElementById("admListaSobras");
    if (!listaEl) return;
    listaEl.innerHTML = `<div class="col-span-full p-8 text-center text-xs font-semibold text-soft-muted">Carregando sobras de CEGs...</div>`;

    try {
      const res = await postApi(API_URL_INTER, { action: "adminListarSobras", token: getTokenInter() });
      sobrasCache = res.sobras || [];
      atualizarBotoesFiltroSobras();
      renderizarSobrasAdmin();
    } catch (err) {
      if (err.message !== "Sessão expirada") {
        listaEl.innerHTML = `<div class="col-span-full p-6 text-center text-xs font-bold text-soft-pink-deep">Erro: ${err.message}</div>`;
      }
    }
  }

  function filtrarSobrasAdmin(status) {
    SoundFX.play("filter");
    filtroStatusSobras = status;
    atualizarBotoesFiltroSobras();
    renderizarSobrasAdmin();
  }

  function atualizarBotoesFiltroSobras() {
    const mapa = {
      "Todos": "adm-sob-st-todos",
      "Ativo": "adm-sob-st-ativo",
      "Vendido": "adm-sob-st-vendido",
      "Arquivado": "adm-sob-st-arquivado"
    };
    Object.keys(mapa).forEach(st => {
      const btn = document.getElementById(mapa[st]);
      if (!btn) return;
      const qtd = st === "Todos" ? sobrasCache.length : sobrasCache.filter(x => x.status === st).length;
      const ativo = filtroStatusSobras === st;
      btn.className = ativo
        ? "text-xs font-bold px-3.5 py-1.5 rounded-full bg-soft-lilac text-white cursor-pointer inline-flex items-center gap-1.5"
        : "text-xs font-bold px-3.5 py-1.5 rounded-full bg-soft-bg text-soft-muted hover:bg-soft-lilac-soft border border-soft-border cursor-pointer inline-flex items-center gap-1.5";
      btn.innerHTML = `<span>${st}</span><span class="text-[10px] px-1.5 py-0.5 rounded-full ${ativo ? "bg-white/25 text-white" : "bg-white text-soft-muted border border-soft-border"}">${qtd}</span>`;
    });
  }

  function alterarStatusSobra(id, novoStatus) {
    const s = sobrasCache.find(x => x.id === id);
    if (!s) return;
    const acaoTxt = novoStatus === "Vendido" ? "marcar como vendido e remover do painel" : (novoStatus === "Arquivado" ? "remover do painel" : "reativar na vitrine");
    pedirConfirmacao({
      titulo: `${novoStatus === "Ativo" ? "Reativar" : (novoStatus === "Vendido" ? "Marcar como vendido?" : "Remover anúncio?")}`,
      mensagem: novoStatus === "Ativo"
        ? `Deseja reativar o anúncio "${s.cegNome}" (${s.valor}) na vitrine?`
        : `Deseja ${acaoTxt} o anúncio "${s.cegNome}" (${s.valor})? A foto será movida para a lixeira do Drive e a ação ficará registrada no Histórico.`,
      textoBotao: novoStatus === "Ativo" ? "Sim, reativar" : (novoStatus === "Vendido" ? "Marcar como Vendido" : "Remover anúncio"),
      perigoso: novoStatus !== "Ativo",
      onConfirm: async () => {
        try {
          const res = await postApi(API_URL_INTER, {
            action: "adminAlterarStatusSobra",
            token: getTokenInter(),
            id,
            status: novoStatus
          });
          if (!res.sucesso) throw new Error(res.erro);
          sobrasCache = res.sobras || [];
          SoundFX.play("success");
          mostrarToast(`Status alterado para ${novoStatus}.`, "sucesso");
          atualizarBotoesFiltroSobras();
          renderizarSobrasAdmin();
        } catch (err) {
          SoundFX.play("error");
          mostrarToast("Erro: " + err.message, "erro");
        }
      }
    });
  }

  function renderizarSobrasAdmin() {
    const listaEl = document.getElementById("admListaSobras");
    if (!listaEl) return;

    const filtradas = filtroStatusSobras === "Todos"
      ? sobrasCache
      : sobrasCache.filter(x => x.status === filtroStatusSobras);

    if (filtradas.length === 0) {
      listaEl.innerHTML = `<div class="col-span-full p-8 text-center text-xs font-semibold text-soft-muted bg-soft-bg rounded-2xl border border-soft-divider">Nenhuma sobra em <strong>${escaparHtml(filtroStatusSobras)}</strong>.</div>`;
      return;
    }

    const badgeSt = (st) => {
      const m = {
        "Ativo": "bg-soft-mint-soft text-soft-mint-deep border-soft-mint-border",
        "Vendido": "bg-soft-pink-soft text-soft-pink-deep border-soft-pink-border",
        "Arquivado": "bg-soft-bg text-soft-muted border-soft-border"
      };
      return `<span class="text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${m[st] || m["Arquivado"]}">${escaparHtml(st)}</span>`;
    };

    listaEl.innerHTML = filtradas.map(s => `
      <div class="bg-white rounded-3xl border border-soft-border p-4 shadow-card flex flex-col gap-3">
        <div class="relative aspect-[2/3] w-full rounded-2xl overflow-hidden bg-soft-bg border border-soft-divider p-2 flex items-center justify-center">
          ${s.fotoUrl ? `<img src="${escaparHtml(s.fotoUrl)}" alt="${escaparHtml(s.cegNome)}" class="max-w-full max-h-full object-contain rounded-xl">` : `<span class="text-[11px] font-bold text-soft-faint">Sem foto ativa</span>`}
          <div class="absolute top-2 left-2 flex gap-1.5">
            ${badgeSt(s.status)}
            <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/90 text-soft-ink border border-soft-border">${s.cegTipo === "inter" ? "Inter" : "Nacional"}</span>
          </div>
        </div>
        <div class="space-y-1 flex-1">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[10px] font-bold text-soft-faint">${escaparHtml(s.id)}</span>
            <span class="font-display text-base font-semibold text-soft-pink-deep">${escaparHtml(s.valor)}</span>
          </div>
          <p class="font-display text-sm font-semibold text-soft-ink leading-snug">${escaparHtml(s.cegNome)}</p>
          ${s.descricao ? `<p class="text-xs text-soft-muted">${escaparHtml(s.descricao)}</p>` : ``}
          <p class="text-[11px] text-soft-muted">WhatsApp: <strong class="text-soft-ink">${escaparHtml(s.whatsapp)}</strong></p>
          ${s.observacoes ? `<p class="text-[11px] text-soft-faint italic">${escaparHtml(s.observacoes)}</p>` : ``}
        </div>
        <div class="pt-2.5 border-t border-soft-divider flex flex-wrap gap-1.5">
          <button type="button" onclick="AdminPanel.prepararEdicaoSobra('${s.id}')" class="flex-1 text-[11px] font-bold bg-soft-blue-soft text-soft-blue-deep py-1.5 px-2.5 rounded-xl cursor-pointer">Editar</button>
          ${s.status === "Ativo" ? `
            <button type="button" onclick="AdminPanel.alterarStatusSobra('${s.id}', 'Vendido')" class="flex-1 text-[11px] font-bold bg-soft-pink-soft text-soft-pink-deep py-1.5 px-2.5 rounded-xl cursor-pointer">Vendido</button>
            <button type="button" onclick="AdminPanel.alterarStatusSobra('${s.id}', 'Arquivado')" class="text-[11px] font-bold bg-soft-bg text-soft-muted border border-soft-border py-1.5 px-2.5 rounded-xl cursor-pointer">Remover</button>
          ` : `
            <button type="button" onclick="AdminPanel.alterarStatusSobra('${s.id}', 'Ativo')" class="flex-1 text-[11px] font-bold bg-soft-mint-soft text-soft-mint-deep py-1.5 px-2.5 rounded-xl cursor-pointer">Reativar</button>
          `}
        </div>
      </div>`).join("");
  }

  /* ==========================================
     4. REPASSES DE JOINERS (VITRINE + APROVAÇÃO)
     ========================================== */
  async function carregarRepassesJoinersAdmin() {
    const listaEl = document.getElementById("admListaRepassesJoiners");
    if (!listaEl) return;
    listaEl.innerHTML = `<div class="p-8 text-center text-xs font-semibold text-soft-muted">Carregando anúncios de Repasses de Joiners...</div>`;

    try {
      const res = await postApi(API_URL_INTER, { action: "adminListarRepassesJoiners", token: getTokenInter() });
      repassesJoinersCache = res.anuncios || [];
      atualizarBotoesFiltroRepassesJoiners();
      renderizarRepassesJoinersAdmin();
    } catch (err) {
      if (err.message !== "Sessão expirada") {
        listaEl.innerHTML = `<div class="p-6 text-center text-xs font-bold text-soft-pink-deep">Erro: ${err.message}</div>`;
      }
    }
  }

  function filtrarRepassesJoinersAdmin(status) {
    SoundFX.play("filter");
    filtroStatusRepassesJoiners = status;
    atualizarBotoesFiltroRepassesJoiners();
    renderizarRepassesJoinersAdmin();
  }

  function atualizarBotoesFiltroRepassesJoiners() {
    const mapa = {
      "Todos": "adm-rj-st-todos",
      "Pendente": "adm-rj-st-pendente",
      "Aprovado": "adm-rj-st-aprovado",
      "Rejeitado": "adm-rj-st-rejeitado",
      "Vendido": "adm-rj-st-vendido",
      "Removido": "adm-rj-st-removido",
      "Arquivado": "adm-rj-st-arquivado"
    };
    Object.keys(mapa).forEach(st => {
      const btn = document.getElementById(mapa[st]);
      if (!btn) return;
      const qtd = st === "Todos" ? repassesJoinersCache.length : repassesJoinersCache.filter(x => x.status === st).length;
      const ativo = filtroStatusRepassesJoiners === st;
      btn.className = ativo
        ? "text-xs font-bold px-3.5 py-1.5 rounded-full bg-soft-pink text-white shadow-soft-btn cursor-pointer inline-flex items-center gap-1.5"
        : "text-xs font-bold px-3.5 py-1.5 rounded-full bg-soft-bg text-soft-muted hover:bg-soft-pink-soft border border-soft-border cursor-pointer inline-flex items-center gap-1.5";
      btn.innerHTML = `<span>${st}</span><span class="text-[10px] px-1.5 py-0.5 rounded-full ${ativo ? "bg-white/25 text-white" : "bg-white text-soft-muted border border-soft-border"}">${qtd}</span>`;
    });
  }

  function abrirModalAprovarRepasseJoiner(id, modo = "aprovar") {
    const an = repassesJoinersCache.find(x => x.id === id);
    if (!an) return;
    SoundFX.play("click");

    rjModalModo = modo;
    rjModalAnuncioId = id;

    document.getElementById("admRjModalTitulo").textContent = modo === "editar" ? "Editar Anúncio Publicado" : "Aprovar e Publicar Repasse";
    document.getElementById("admRjModalSubtitulo").textContent = modo === "editar"
      ? "Atualize a foto, o valor ou o WhatsApp de contato deste anúncio."
      : "Ao aprovar, o sistema revalidará o pagamento na planilha antes de publicar.";

    document.getElementById("admRjModalResumo").innerHTML = `
      <p><strong class="text-soft-ink">Anunciante:</strong> ${escaparHtml(an.joinerNome)}</p>
      <p><strong class="text-soft-ink">CEG:</strong> ${escaparHtml(an.cegNome)} (${an.cegTipo === "inter" ? "Internacional" : "Nacional"})</p>
      <p><strong class="text-soft-ink">Item:</strong> ${escaparHtml(an.item)}</p>
      <p><strong class="text-soft-mint-deep">Pagamento na planilha:</strong> ${escaparHtml(an.pagamentoDetalhes || an.pagamentoStatus || "Quitado")}</p>`;

    document.getElementById("admRjValor").value = an.valor || "";
    document.getElementById("admRjWhatsapp").value = an.whatsappPublico || an.joinerWhatsapp || "";
    const descInp = document.getElementById("admRjDescricao");
    if (descInp) descInp.value = an.descricao || "";
    document.getElementById("admRjObs").value = an.observacoesAdmin || "";
    document.getElementById("admRjFoto").value = "";
    document.getElementById("admRjFotoHint").textContent = an.fotoUrl
      ? "Este anúncio já tem foto salva. Envie uma nova apenas se desejar substituí-la."
      : "Obrigatória para publicar o anúncio na vitrine.";

    const errEl = document.getElementById("admRjModalErro");
    if (errEl) errEl.classList.add("hidden");

    const btn = document.getElementById("btnAdmRjConfirmar");
    if (btn) btn.textContent = modo === "editar" ? "Salvar Alterações" : "Aprovar e Publicar";

    abrirModalSuave("modalAdminAprovarRepasse");
  }

  async function salvarModalRepasseJoiner(evt) {
    if (evt) evt.preventDefault();
    const valor = (document.getElementById("admRjValor")?.value || "").trim();
    const whatsappPublico = (document.getElementById("admRjWhatsapp")?.value || "").trim();
    const descricao = (document.getElementById("admRjDescricao")?.value || "").trim();
    const observacoesAdmin = (document.getElementById("admRjObs")?.value || "").trim();
    const fotoInput = document.getElementById("admRjFoto");
    const errEl = document.getElementById("admRjModalErro");
    const btn = document.getElementById("btnAdmRjConfirmar");

    if (errEl) errEl.classList.add("hidden");
    const an = repassesJoinersCache.find(x => x.id === rjModalAnuncioId);

    if (!valor || !whatsappPublico) {
      if (errEl) {
        errEl.textContent = "Informe o valor de venda e o WhatsApp de contato.";
        errEl.classList.remove("hidden");
      }
      return;
    }

    if (rjModalModo === "aprovar" && !(an && an.fotoUrl) && (!fotoInput.files || fotoInput.files.length === 0)) {
      if (errEl) {
        errEl.textContent = "Envie a foto do item para aprovar e publicar.";
        errEl.classList.remove("hidden");
      }
      return;
    }

    btn.disabled = true;
    btn.textContent = rjModalModo === "aprovar" ? "Revalidando e publicando..." : "Salvando...";

    try {
      const payload = {
        action: rjModalModo === "editar" ? "adminEditarRepasseJoiner" : "adminAprovarRepasseJoiner",
        token: getTokenInter(),
        id: rjModalAnuncioId,
        valor,
        whatsappPublico,
        descricao,
        observacoesAdmin
      };

      if (fotoInput.files && fotoInput.files.length > 0) {
        const f = fotoInput.files[0];
        payload.base64 = await lerArquivoBase64(f);
        payload.fileName = f.name;
        payload.mimeType = f.type || "image/jpeg";
      }

      const res = await postApi(API_URL_INTER, payload);
      if (Array.isArray(res.anuncios)) {
        repassesJoinersCache = res.anuncios;
        atualizarBotoesFiltroRepassesJoiners();
        renderizarRepassesJoinersAdmin();
      }

      if (!res.sucesso) {
        SoundFX.play("error");
        if (errEl) {
          errEl.textContent = res.erro || "Não foi possível concluir a ação.";
          errEl.classList.remove("hidden");
        }
        return;
      }

      SoundFX.play("success");
      fecharModalSuave("modalAdminAprovarRepasse");
      mostrarToast(rjModalModo === "editar" ? "Anúncio atualizado!" : "Anúncio aprovado e publicado na lojinha!", "sucesso");
    } catch (err) {
      SoundFX.play("error");
      if (errEl) {
        errEl.textContent = "Erro: " + err.message;
        errEl.classList.remove("hidden");
      }
    } finally {
      btn.disabled = false;
      btn.textContent = rjModalModo === "editar" ? "Salvar Alterações" : "Aprovar e Publicar";
    }
  }

  function alterarStatusRepasseJoiner(id, novoStatus) {
    const an = repassesJoinersCache.find(x => x.id === id);
    if (!an) return;
    pedirConfirmacao({
      titulo: `${novoStatus === "Vendido" ? "Marcar como vendido?" : (novoStatus === "Rejeitado" ? "Rejeitar solicitação?" : "Remover anúncio?")}`,
      mensagem: `O anúncio "${an.item}" (${an.cegNome}) de ${an.joinerNome} será removido da vitrine e do painel (a foto irá para a lixeira do Drive e o registro ficará salvo no Histórico).`,
      textoBotao: novoStatus === "Arquivado" ? "Confirmar remoção" : `Confirmar (${novoStatus})`,
      perigoso: true,
      onConfirm: async () => {
        try {
          const res = await postApi(API_URL_INTER, {
            action: "adminAlterarStatusRepasseJoiner",
            token: getTokenInter(),
            id,
            status: novoStatus
          });
          if (!res.sucesso) throw new Error(res.erro);
          repassesJoinersCache = res.anuncios || [];
          SoundFX.play("click");
          mostrarToast(`Anúncio marcado como ${novoStatus} e removido do painel.`, "sucesso");
          atualizarBotoesFiltroRepassesJoiners();
          renderizarRepassesJoinersAdmin();
        } catch (err) {
          SoundFX.play("error");
          mostrarToast("Erro: " + err.message, "erro");
        }
      }
    });
  }

  function renderizarRepassesJoinersAdmin() {
    const listaEl = document.getElementById("admListaRepassesJoiners");
    if (!listaEl) return;

    const filtrados = filtroStatusRepassesJoiners === "Todos"
      ? repassesJoinersCache
      : repassesJoinersCache.filter(x => x.status === filtroStatusRepassesJoiners);

    if (filtrados.length === 0) {
      listaEl.innerHTML = `<div class="p-8 text-center text-xs font-semibold text-soft-muted bg-soft-bg rounded-2xl border border-soft-divider">Nenhuma solicitação em <strong>${escaparHtml(filtroStatusRepassesJoiners)}</strong>.</div>`;
      return;
    }

    const badgeSt = (st) => {
      const m = {
        "Pendente": "bg-soft-yellow-soft text-soft-yellow-deep border-soft-yellow-border",
        "Aprovado": "bg-soft-mint-soft text-soft-mint-deep border-soft-mint-border",
        "Rejeitado": "bg-soft-pink-soft text-soft-pink-deep border-soft-pink-border",
        "Vendido": "bg-soft-lilac-soft text-soft-lilac-deep border-soft-lilac-border",
        "Removido": "bg-soft-bg text-soft-muted border-soft-border",
        "Arquivado": "bg-soft-bg text-soft-muted border-soft-border"
      };
      return `<span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${m[st] || m["Arquivado"]}">${escaparHtml(st)}</span>`;
    };

    listaEl.innerHTML = filtrados.map(an => {
      const linkWpp = gerarLinkWpp(an.whatsappPublico || an.joinerWhatsapp);
      const pagQuitado = String(an.pagamentoStatus || "").toLowerCase() === "quitado";

      return `
        <div class="bg-white rounded-3xl border border-soft-border p-5 shadow-card space-y-3.5">
          <div class="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-soft-divider">
            <div class="space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-display text-sm font-semibold text-soft-ink">${escaparHtml(an.id)}</span>
                <span class="text-[10px] font-bold px-2 py-0.5 rounded-full border ${an.cegTipo === "inter" ? "text-soft-lilac-deep bg-soft-lilac-soft border-soft-lilac-border" : "text-soft-blue-deep bg-soft-blue-soft border-soft-blue-border"}">${an.cegTipo === "inter" ? "Inter" : "Nacional"}</span>
                ${badgeSt(an.status)}
              </div>
              <p class="text-[11px] text-soft-faint font-semibold">Solicitado em ${escaparHtml(an.dataHora)}${an.analisadoPor ? ` • Analisado por ${escaparHtml(an.analisadoPor)} (${escaparHtml(an.analisadoEm)})` : ""}</p>
              ${an.encerradoEm ? `<p class="text-[11px] font-bold ${an.status === "Vendido" ? "text-soft-lilac-deep" : "text-soft-muted"}">${an.status === "Vendido" ? "Vendido" : "Removido"} em ${escaparHtml(an.encerradoEm)}${an.encerradoPor ? ` por ${escaparHtml(an.encerradoPor)}` : ""}</p>` : ``}
            </div>
            ${an.valor ? `<span class="font-display text-lg font-semibold text-soft-pink-deep">${escaparHtml(an.valor)}</span>` : ``}
          </div>

          <div class="flex flex-col sm:flex-row gap-4">
            ${an.fotoUrl ? `<img src="${escaparHtml(an.fotoUrl)}" alt="${escaparHtml(an.item)}" class="w-full sm:w-28 h-28 rounded-2xl object-cover border border-soft-border shrink-0">` : ``}
            <div class="flex-1 space-y-2 text-xs">
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div class="bg-soft-bg border border-soft-divider rounded-2xl p-3">
                  <p class="text-[10px] font-bold uppercase tracking-wider text-soft-faint">Anunciante</p>
                  <p class="font-bold text-soft-ink mt-0.5">${escaparHtml(an.joinerNome)}</p>
                  <div class="flex items-center justify-between gap-2 mt-1">
                    <span class="text-soft-muted font-semibold">${escaparHtml(an.whatsappPublico || an.joinerWhatsapp)}</span>
                    ${linkWpp ? `<a href="${linkWpp}" target="_blank" rel="noopener noreferrer" class="text-[10px] font-bold text-soft-mint-deep bg-soft-mint-soft border border-soft-mint-border px-2 py-0.5 rounded-full">WhatsApp</a>` : ``}
                  </div>
                </div>
                <div class="bg-soft-blush/65 border border-soft-pink-border/70 rounded-2xl p-3">
                  <p class="text-[10px] font-bold uppercase tracking-wider text-soft-pink-deep">CEG &amp; Item (Linha #${Number(an.rowIndex) || "?"})</p>
                  <p class="font-bold text-soft-ink mt-0.5">${escaparHtml(an.cegNome)}</p>
                  <p class="text-soft-muted font-semibold mt-0.5">${escaparHtml(an.item)}</p>
                </div>
              </div>

              <div class="rounded-2xl px-3.5 py-2 border text-[11px] font-semibold ${pagQuitado ? "bg-soft-mint-soft/75 border-soft-mint-border text-soft-mint-deep" : "bg-soft-pink-soft border-soft-pink text-soft-pink-deep"}">
                <strong>Situação de pagamento (planilha):</strong> ${escaparHtml(an.pagamentoDetalhes || an.pagamentoStatus || "Verificar")}
              </div>

              ${an.observacoesAdmin ? `<p class="text-[11px] text-soft-muted"><strong>Obs. Admin:</strong> ${escaparHtml(an.observacoesAdmin)}</p>` : ``}
            </div>
          </div>

          <div class="pt-3 border-t border-soft-divider flex flex-wrap gap-2">
            ${an.status === "Pendente" ? `
              <button type="button" data-ripple onclick="AdminPanel.abrirModalAprovarRepasseJoiner('${an.id}', 'aprovar')" class="btn-interactive btn-sheen bg-soft-mint hover:bg-soft-mint-deep text-white text-xs font-bold px-4 py-2 rounded-full cursor-pointer">
                Aprovar e Publicar
              </button>
              <button type="button" data-ripple onclick="AdminPanel.alterarStatusRepasseJoiner('${an.id}', 'Rejeitado')" class="btn-interactive bg-soft-pink-soft hover:bg-soft-pink text-soft-pink-deep hover:text-white border border-soft-pink-border text-xs font-bold px-4 py-2 rounded-full cursor-pointer">
                Rejeitar
              </button>
            ` : ``}
            ${an.status === "Aprovado" ? `
              <button type="button" data-ripple onclick="AdminPanel.abrirModalAprovarRepasseJoiner('${an.id}', 'editar')" class="btn-interactive bg-soft-blue-soft text-soft-blue-deep border border-soft-blue-border text-xs font-bold px-4 py-2 rounded-full cursor-pointer">
                Editar Anúncio
              </button>
              <button type="button" data-ripple onclick="AdminPanel.alterarStatusRepasseJoiner('${an.id}', 'Vendido')" class="btn-interactive bg-soft-pink text-white text-xs font-bold px-4 py-2 rounded-full cursor-pointer">
                Marcar como Vendido
              </button>
              <button type="button" data-ripple onclick="AdminPanel.alterarStatusRepasseJoiner('${an.id}', 'Removido')" class="btn-interactive bg-soft-bg text-soft-muted border border-soft-border text-xs font-bold px-4 py-2 rounded-full cursor-pointer">
                Remover
              </button>
            ` : ``}
          </div>
        </div>`;
    }).join("");
  }

  /* ==========================================
     5. REPASSES COMBINADOS (ACOMPANHAMENTO + CONFIRMAÇÃO AUTOMÁTICA)
     ========================================== */
  function badgeStatusRepasse(status) {
    const mapa = {
      "Pendente": "bg-soft-yellow-soft text-soft-yellow-deep border-soft-yellow-border",
      "Em análise": "bg-soft-blue-soft text-soft-blue-deep border-soft-blue-border",
      "Concluído": "bg-soft-mint-soft text-soft-mint-deep border-soft-mint-border",
      "Cancelado": "bg-soft-pink-soft text-soft-pink-deep border-soft-pink-border"
    };
    const cls = mapa[status] || mapa["Pendente"];
    return `<span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${cls}">${escaparHtml(status)}</span>`;
  }

  async function carregarRepassesAdmin() {
    const listaEl = document.getElementById("admListaRepasses");
    if (!listaEl) return;
    listaEl.innerHTML = `<div class="p-8 text-center text-xs font-semibold text-soft-muted">Carregando solicitações de repasse...</div>`;

    try {
      const res = await postApi(API_URL_INTER, { action: "adminListarRepasses", token: getTokenInter() });
      repassesCache = res.repasses || [];
      atualizarBotoesFiltroRepasse();
      renderizarRepassesAdmin();
    } catch (err) {
      if (err.message !== "Sessão expirada") {
        listaEl.innerHTML = `<div class="p-6 text-center text-xs font-bold text-soft-pink-deep">Erro ao carregar repasses: ${err.message}</div>`;
      }
    }
  }

  function filtrarRepassesAdmin(status) {
    SoundFX.play("filter");
    filtroStatusRepasse = status;
    atualizarBotoesFiltroRepasse();
    renderizarRepassesAdmin();
  }

  function atualizarBotoesFiltroRepasse() {
    const mapaIds = {
      "Todos": "adm-rep-st-todos",
      "Pendente": "adm-rep-st-pendente",
      "Em análise": "adm-rep-st-analise",
      "Concluído": "adm-rep-st-concluido",
      "Cancelado": "adm-rep-st-cancelado"
    };

    Object.keys(mapaIds).forEach(st => {
      const btn = document.getElementById(mapaIds[st]);
      if (!btn) return;
      const qtd = st === "Todos"
        ? repassesCache.length
        : repassesCache.filter(r => r.status === st).length;
      const ativo = filtroStatusRepasse === st;
      btn.className = ativo
        ? "text-xs font-bold px-3.5 py-1.5 rounded-full bg-soft-pink text-white shadow-soft-btn cursor-pointer inline-flex items-center gap-1.5"
        : "text-xs font-bold px-3.5 py-1.5 rounded-full bg-soft-bg text-soft-muted hover:bg-soft-pink-soft border border-soft-border cursor-pointer inline-flex items-center gap-1.5";
      btn.innerHTML = `<span>${st}</span><span class="text-[10px] px-1.5 py-0.5 rounded-full ${ativo ? "bg-white/25 text-white" : "bg-white text-soft-muted border border-soft-border"}">${qtd}</span>`;
    });
  }

  function renderizarRepassesAdmin() {
    const listaEl = document.getElementById("admListaRepasses");
    if (!listaEl) return;

    const filtrados = filtroStatusRepasse === "Todos"
      ? repassesCache
      : repassesCache.filter(r => r.status === filtroStatusRepasse);

    if (filtrados.length === 0) {
      listaEl.innerHTML = `<div class="p-8 text-center text-xs font-semibold text-soft-muted bg-soft-bg rounded-2xl border border-soft-divider">Nenhuma solicitação de repasse em <strong>${escaparHtml(filtroStatusRepasse)}</strong>.</div>`;
      return;
    }

    listaEl.innerHTML = filtrados.map(r => {
      const idx = repassesCache.indexOf(r);
      const ehInter = r.cegTipo === "inter";
      const badgeTipo = ehInter
        ? `<span class="text-[10px] font-bold text-soft-lilac-deep bg-soft-lilac-soft border border-soft-lilac-border px-2 py-0.5 rounded-full">Inter</span>`
        : `<span class="text-[10px] font-bold text-soft-blue-deep bg-soft-blue-soft border border-soft-blue-border px-2 py-0.5 rounded-full">Nacional</span>`;

      const linkEnvia = gerarLinkWpp(r.enviaWhatsapp);
      const linkRecebe = gerarLinkWpp(r.recebeWhatsapp);

      return `
        <div class="bg-white rounded-3xl border border-soft-border p-5 shadow-card space-y-4">
          <div class="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-soft-divider">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-display text-sm font-semibold text-soft-ink">${escaparHtml(r.id)}</span>
                ${badgeTipo}
                ${badgeStatusRepasse(r.status)}
              </div>
              <p class="text-[11px] text-soft-faint font-semibold mt-1">Registrado em ${escaparHtml(r.dataHora)}</p>
            </div>
          </div>

          <div class="bg-soft-blush/65 border border-soft-pink-border/70 rounded-2xl p-3.5 space-y-1.5">
            <p class="text-[11px] font-bold uppercase tracking-wider text-soft-pink-deep">CEG &amp; Itens</p>
            <p class="font-display text-sm font-semibold text-soft-ink">${escaparHtml(r.cegNome)}</p>
            <p class="text-xs text-soft-muted leading-relaxed whitespace-pre-line">${escaparHtml(r.itens)}</p>
          </div>

          ${r.observacaoUsuario ? `
            <div class="bg-soft-yellow-soft/80 border border-soft-yellow-border rounded-2xl p-3.5 space-y-1">
              <p class="text-[10px] font-bold uppercase tracking-wider text-soft-yellow-deep">Observação de quem solicitou</p>
              <p class="text-xs text-soft-ink leading-relaxed whitespace-pre-line">${escaparHtml(r.observacaoUsuario)}</p>
            </div>` : ``}

          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div class="bg-soft-bg border border-soft-divider rounded-2xl p-3.5 space-y-1.5">
              <p class="text-[10px] font-bold uppercase tracking-wider text-soft-blue-deep">Quem está enviando</p>
              <p class="text-xs font-bold text-soft-ink">${escaparHtml(r.enviaNome)}</p>
              <div class="flex items-center justify-between gap-2 pt-1">
                <span class="text-xs font-semibold text-soft-muted">${escaparHtml(r.enviaWhatsapp)}</span>
                ${linkEnvia ? `<a href="${linkEnvia}" target="_blank" rel="noopener noreferrer" class="text-[11px] font-bold text-soft-mint-deep bg-soft-mint-soft border border-soft-mint-border px-2.5 py-1 rounded-full">WhatsApp</a>` : ``}
              </div>
            </div>

            <div class="bg-soft-bg border border-soft-divider rounded-2xl p-3.5 space-y-1.5">
              <p class="text-[10px] font-bold uppercase tracking-wider text-soft-lilac-deep">Quem vai receber</p>
              <p class="text-xs font-bold text-soft-ink">${escaparHtml(r.recebeNome)}</p>
              <div class="flex items-center justify-between gap-2 pt-1">
                <span class="text-xs font-semibold text-soft-muted">${escaparHtml(r.recebeWhatsapp)}</span>
                ${linkRecebe ? `<a href="${linkRecebe}" target="_blank" rel="noopener noreferrer" class="text-[11px] font-bold text-soft-mint-deep bg-soft-mint-soft border border-soft-mint-border px-2.5 py-1 rounded-full">WhatsApp</a>` : ``}
              </div>
            </div>
          </div>

          <div class="pt-3 border-t border-soft-divider space-y-2.5">
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-start">
              <div>
                <label class="block text-[11px] font-bold text-soft-muted mb-1">Status</label>
                <select id="admRepStatus_${idx}" class="w-full rounded-2xl border border-soft-border bg-soft-bg px-3 py-2 text-xs font-bold text-soft-ink">
                  ${["Pendente", "Em análise", "Concluído", "Cancelado"].map(st => `<option value="${st}" ${r.status === st ? "selected" : ""}>${st}</option>`).join("")}
                </select>
              </div>
              <div class="sm:col-span-2">
                <label class="block text-[11px] font-bold text-soft-muted mb-1">Observações internas</label>
                <textarea id="admRepObs_${idx}" rows="2" placeholder="Anote aqui o andamento manual na planilha..." class="w-full rounded-2xl border border-soft-border bg-soft-bg px-3 py-2 text-xs font-semibold text-soft-ink">${escaparHtml(r.observacoes)}</textarea>
              </div>
            </div>
            <div class="flex flex-wrap justify-end gap-2">
              ${(r.status === "Pendente" || r.status === "Em análise") ? `
                <button type="button" data-ripple onclick="AdminPanel.abrirPreviaRepasse('${r.id}')" class="btn-interactive btn-sheen bg-soft-mint hover:bg-soft-mint-deep text-white text-xs font-bold px-4 py-2 rounded-full cursor-pointer">
                  Confirmar repasse
                </button>` : ``}
              <button type="button" data-ripple id="btnAdmSalvarRep_${idx}" onclick="AdminPanel.salvarRepasseAdmin(${idx})" class="btn-interactive btn-sheen bg-soft-pink text-white text-xs font-bold px-4 py-2 rounded-full shadow-soft-btn cursor-pointer">
                Salvar acompanhamento
              </button>
            </div>
          </div>
        </div>`;
    }).join("");
  }

  async function salvarRepasseAdmin(idx) {
    const rep = repassesCache[idx];
    if (!rep) return;

    const status = document.getElementById(`admRepStatus_${idx}`)?.value || rep.status;
    const observacoes = document.getElementById(`admRepObs_${idx}`)?.value || "";
    const btn = document.getElementById(`btnAdmSalvarRep_${idx}`);

    if (btn) {
      btn.disabled = true;
      btn.textContent = "Salvando...";
    }

    try {
      const res = await postApi(API_URL_INTER, {
        action: "adminAtualizarRepasse",
        token: getTokenInter(),
        id: rep.id,
        status,
        observacoes
      });
      if (!res.sucesso) throw new Error(res.erro || "Erro ao atualizar.");
      repassesCache = res.repasses || repassesCache;
      SoundFX.play("success");
      mostrarToast("Acompanhamento do repasse salvo!", "sucesso");
      atualizarBotoesFiltroRepasse();
      renderizarRepassesAdmin();
    } catch (err) {
      SoundFX.play("error");
      mostrarToast("Erro ao salvar: " + err.message, "erro");
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Salvar acompanhamento";
      }
    }
  }

  async function abrirPreviaRepasse(id) {
    SoundFX.play("click");
    repasseConfirmIdAtual = id;

    const corpo = document.getElementById("admConfRepCorpo");
    const sub = document.getElementById("admConfRepSub");
    const btn = document.getElementById("btnAdmConfRepExecutar");

    if (sub) sub.textContent = `Protocolo ${id}`;
    if (corpo) corpo.innerHTML = `<div class="py-8 text-center text-xs font-semibold text-soft-muted">Validando CEG, itens e linhas na planilha oficial...</div>`;
    if (btn) { btn.disabled = true; btn.textContent = "Validando..."; }

    abrirModalSuave("modalAdminConfirmarRepasse");

    try {
      const res = await postApi(API_URL_INTER, {
        action: "adminPreviaRepasse",
        token: getTokenInter(),
        id
      });

      if (!res.sucesso || !res.previa) {
        SoundFX.play("error");
        if (corpo) {
          corpo.innerHTML = `
            <div class="bg-soft-pink-soft border border-soft-pink text-soft-pink-deep rounded-2xl p-4 space-y-1.5">
              <p class="font-bold">Não foi possível automatizar este repasse</p>
              <p class="leading-relaxed">${escaparHtml(res.erro || "Erro ao validar na planilha.")}</p>
              ${res.requerRevisaoManual ? `<p class="text-[11px] font-bold pt-1">Nenhuma célula foi alterada. Faça a conferência manual na planilha.</p>` : ``}
            </div>`;
        }
        if (btn) { btn.disabled = true; btn.textContent = "Revisão manual"; }
        return;
      }

      const p = res.previa;
      const avisosHtml = (p.avisos && p.avisos.length > 0)
        ? `<div class="bg-soft-yellow-soft border border-soft-yellow-border text-soft-yellow-deep rounded-2xl p-3 space-y-1 font-semibold">${p.avisos.map(a => `<p>⚠️ ${escaparHtml(a)}</p>`).join("")}</div>`
        : ``;

      if (corpo) {
        corpo.innerHTML = `
          <div class="bg-soft-blush/70 border border-soft-pink-border rounded-2xl p-3.5 space-y-1">
            <p class="text-[10px] font-bold uppercase tracking-wider text-soft-pink-deep">CEG &amp; Itens Transferidos</p>
            <p class="font-display text-sm font-semibold text-soft-ink">${escaparHtml(p.cegNome)} <span class="text-[11px] font-bold text-soft-muted">(${p.cegTipo === "inter" ? "Internacional" : "Nacional"})</span></p>
            <p class="font-bold text-soft-pink-deep">Itens: ${escaparHtml(p.itensTransferidos)}</p>
          </div>

          <div class="bg-soft-bg border border-soft-divider rounded-2xl p-3.5 space-y-1">
            <p class="text-[10px] font-bold uppercase tracking-wider text-soft-blue-deep">Origem — ${escaparHtml(p.origemJoiner)} (Linha #${p.origemRow})</p>
            <p class="text-soft-muted"><strong>Antes:</strong> ${escaparHtml(p.origemAntes)}</p>
            <p class="text-soft-ink"><strong>Depois:</strong> <span class="${p.arquivarOrigem ? "text-rose-700 font-bold" : "font-bold"}">${escaparHtml(p.origemDepois)}</span></p>
          </div>

          <div class="bg-soft-bg border border-soft-divider rounded-2xl p-3.5 space-y-1">
            <p class="text-[10px] font-bold uppercase tracking-wider text-soft-lilac-deep">Destinatário — ${escaparHtml(p.destinoJoiner)} (${p.destinoExiste ? "Linha #" + p.destinoRow : "Nova linha #" + p.destinoRow})</p>
            <p class="text-soft-muted"><strong>Antes:</strong> ${escaparHtml(p.destinoAntes)}</p>
            <p class="text-soft-mint-deep"><strong>Depois:</strong> <strong>${escaparHtml(p.destinoDepois)}</strong></p>
          </div>

          <div class="bg-soft-blue-soft/70 border border-soft-blue-border text-soft-blue-deep rounded-2xl p-3 font-semibold leading-relaxed">
            ${escaparHtml(p.acaoValorDestino)}
          </div>

          ${avisosHtml}`;
      }

      if (btn) { btn.disabled = false; btn.textContent = "Confirmar repasse"; }
    } catch (err) {
      SoundFX.play("error");
      if (corpo) corpo.innerHTML = `<div class="bg-soft-pink-soft border border-soft-pink text-soft-pink-deep rounded-2xl p-4 font-bold">Erro: ${escaparHtml(err.message)}</div>`;
      if (btn) { btn.disabled = true; btn.textContent = "Indisponível"; }
    }
  }

  async function executarConfirmacaoRepasse() {
    if (!repasseConfirmIdAtual) return;
    const btn = document.getElementById("btnAdmConfRepExecutar");
    const corpo = document.getElementById("admConfRepCorpo");

    if (btn) { btn.disabled = true; btn.textContent = "Aplicando na planilha..."; }

    try {
      const res = await postApi(API_URL_INTER, {
        action: "adminConfirmarRepasse",
        token: getTokenInter(),
        id: repasseConfirmIdAtual
      });

      if (!res.sucesso) {
        SoundFX.play("error");
        if (corpo) {
          corpo.innerHTML += `<div class="bg-soft-pink-soft border border-soft-pink text-soft-pink-deep rounded-2xl p-3 font-bold">${escaparHtml(res.erro || "Erro ao executar repasse.")}</div>`;
        }
        mostrarToast(res.erro || "Não foi possível concluir o repasse.", "erro");
        if (btn) { btn.disabled = false; btn.textContent = "Tentar novamente"; }
        return;
      }

      repassesCache = res.repasses || repassesCache;
      try { sessionStorage.removeItem("bighug_ml_indice_v2"); } catch (e) {}
      SoundFX.play("success");
      fecharModalSuave("modalAdminConfirmarRepasse");
      mostrarToast("Repasse aplicado na planilha e marcado como Concluído!", "sucesso");
      atualizarBotoesFiltroRepasse();
      renderizarRepassesAdmin();
    } catch (err) {
      SoundFX.play("error");
      mostrarToast("Erro: " + err.message, "erro");
      if (btn) { btn.disabled = false; btn.textContent = "Confirmar repasse"; }
    }
  }

  /* ==========================================
     6. NOSSA EQUIPE
     ========================================== */
  function normalizarLinkX(valor) {
    const raw = String(valor || "").trim();
    if (!raw) return "";
    if (/^https?:\/\//i.test(raw)) return raw;
    const handle = raw.replace(/^@/, "").replace(/^\/+/, "");
    return handle ? `https://x.com/${handle}` : "";
  }

  async function carregarEquipeAdmin() {
    const lista = document.getElementById("admListaEquipe");
    lista.innerHTML = `<div class="p-6 text-center text-xs text-soft-muted">Carregando equipe...</div>`;
    try {
      const res = await postApi(API_URL_INTER, { action: "adminListarEquipe", token: getTokenInter() });
      equipeCache = res.equipe || [];
      if (equipeCache.length === 0) {
        lista.innerHTML = `<div class="p-6 text-center text-xs text-soft-muted bg-soft-bg rounded-2xl">Nenhum integrante cadastrado ainda. Use o formulário acima para adicionar!</div>`;
        return;
      }
      lista.innerHTML = equipeCache.map((m, idx) => {
        const handleX = m.twitterUrl ? m.twitterUrl.replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "@").replace(/\/$/, "") : "";
        return `
        <div class="bg-white rounded-2xl border border-soft-border p-3.5 flex items-center justify-between gap-3 shadow-card">
          <div class="flex items-center gap-3 min-w-0">
            ${m.fotoUrl
              ? `<img src="${m.fotoUrl}" alt="${m.nome}" class="w-12 h-12 rounded-full object-cover border border-soft-pink-border shrink-0">`
              : `<div class="w-12 h-12 rounded-full bg-soft-pink-soft border border-soft-pink-border flex items-center justify-center shrink-0">${SOFT_ICONS.user}</div>`}
            <div class="min-w-0">
              <p class="font-display text-sm font-semibold text-soft-ink truncate">${m.nome}</p>
              <div class="flex flex-wrap items-center gap-1.5 mt-0.5">
                ${m.funcao ? `<span class="text-[11px] font-bold text-soft-pink-deep truncate">${m.funcao}</span>` : ``}
                ${handleX ? `<span class="text-[10px] font-bold text-soft-blue-deep bg-soft-blue-soft border border-soft-blue-border px-2 py-0.5 rounded-full truncate">${handleX}</span>` : `<span class="text-[10px] font-semibold text-soft-faint">Sem link do X</span>`}
              </div>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" onclick="AdminPanel.moverMembro(${idx}, -1)" ${idx === 0 ? "disabled" : ""} class="w-7 h-7 rounded-lg bg-soft-bg border border-soft-border text-xs font-bold disabled:opacity-30 cursor-pointer" title="Subir">↑</button>
            <button type="button" onclick="AdminPanel.moverMembro(${idx}, 1)" ${idx === equipeCache.length - 1 ? "disabled" : ""} class="w-7 h-7 rounded-lg bg-soft-bg border border-soft-border text-xs font-bold disabled:opacity-30 cursor-pointer" title="Descer">↓</button>
            <button type="button" onclick="AdminPanel.prepararEdicaoMembro('${m.id}')" class="text-[11px] font-bold bg-soft-blue-soft text-soft-blue-deep px-2.5 py-1.5 rounded-xl cursor-pointer">Editar</button>
            <button type="button" onclick="AdminPanel.excluirMembro('${m.id}', '${m.nome.replace(/'/g, "\\'")}')" class="text-[11px] font-bold bg-soft-pink-soft text-soft-pink-deep px-2.5 py-1.5 rounded-xl cursor-pointer">Remover</button>
          </div>
        </div>`;
      }).join("");
    } catch (err) {
      lista.innerHTML = `<div class="p-6 text-center text-xs font-bold text-soft-pink-deep">Erro: ${err.message}</div>`;
    }
  }

  function prepararEdicaoMembro(id) {
    const m = equipeCache.find(x => x.id === id);
    if (!m) return;
    document.getElementById("admEqId").value = m.id;
    document.getElementById("admEqNome").value = m.nome;
    document.getElementById("admEqFuncao").value = m.funcao;
    document.getElementById("admEqTwitter").value = m.twitterUrl || "";
    document.getElementById("admEqDesc").value = m.descricao;
    document.getElementById("btnAdmSalvarEq").textContent = "Salvar Alterações";
    document.getElementById("admEqNome").focus();
  }

  function limparFormMembro() {
    document.getElementById("admEqId").value = "";
    document.getElementById("admEqNome").value = "";
    document.getElementById("admEqFuncao").value = "";
    document.getElementById("admEqTwitter").value = "";
    document.getElementById("admEqDesc").value = "";
    document.getElementById("admEqFoto").value = "";
    document.getElementById("btnAdmSalvarEq").textContent = "Adicionar Integrante";
  }

  async function salvarMembroEquipe() {
    const id = document.getElementById("admEqId").value;
    const nome = (document.getElementById("admEqNome").value || "").trim();
    const funcao = (document.getElementById("admEqFuncao").value || "").trim();
    const twitterUrl = normalizarLinkX(document.getElementById("admEqTwitter").value);
    const descricao = (document.getElementById("admEqDesc").value || "").trim();
    const fotoInput = document.getElementById("admEqFoto");
    const btn = document.getElementById("btnAdmSalvarEq");

    if (!nome) { mostrarToast("Informe o nome do integrante.", "aviso"); return; }

    btn.disabled = true;
    btn.textContent = "Salvando...";
    try {
      const payload = {
        action: "adminSalvarMembroEquipe",
        token: getTokenInter(),
        id,
        nome,
        funcao,
        twitterUrl,
        descricao
      };
      if (fotoInput.files && fotoInput.files.length > 0) {
        const f = fotoInput.files[0];
        payload.base64 = await lerArquivoBase64(f);
        payload.fileName = f.name;
        payload.mimeType = f.type || "image/jpeg";
      }
      const res = await postApi(API_URL_INTER, payload);
      if (!res.sucesso) throw new Error(res.erro);
      limparFormMembro();
      SoundFX.play("success");
      mostrarToast("Integrante salvo com sucesso!", "sucesso");
      carregarEquipeAdmin();
    } catch (err) {
      SoundFX.play("error");
      mostrarToast("Erro ao salvar: " + err.message, "erro");
    } finally {
      btn.disabled = false;
      if (!document.getElementById("admEqId").value) btn.textContent = "Adicionar Integrante";
    }
  }

  async function moverMembro(idx, direcao) {
    const novoIdx = idx + direcao;
    if (novoIdx < 0 || novoIdx >= equipeCache.length) return;
    const copia = [...equipeCache];
    const [movido] = copia.splice(idx, 1);
    copia.splice(novoIdx, 0, movido);
    try {
      await postApi(API_URL_INTER, {
        action: "adminReordenarEquipe",
        token: getTokenInter(),
        ids: copia.map(m => m.id)
      });
      SoundFX.play("filter");
      carregarEquipeAdmin();
    } catch (err) {
      mostrarToast("Erro ao reordenar: " + err.message, "erro");
    }
  }

  function excluirMembro(id, nome) {
    pedirConfirmacao({
      titulo: "Remover integrante?",
      mensagem: `"${nome}" será removido(a) da página Nossa equipe.`,
      textoBotao: "Remover",
      perigoso: true,
      onConfirm: async () => {
        try {
          await postApi(API_URL_INTER, { action: "adminExcluirMembroEquipe", token: getTokenInter(), id });
          SoundFX.play("click");
          mostrarToast("Integrante removido.", "aviso");
          carregarEquipeAdmin();
        } catch (err) {
          mostrarToast("Erro ao remover: " + err.message, "erro");
        }
      }
    });
  }

  /* ==========================================
     7. LOGS ADMINISTRATIVOS
     ========================================== */
  async function carregarLogsAdmin() {
    const box = document.getElementById("admListaLogs");
    box.innerHTML = `<div class="p-6 text-center text-xs text-soft-muted">Carregando histórico...</div>`;
    try {
      const res = await postApi(API_URL_INTER, { action: "adminListarLogs", token: getTokenInter() });
      const logs = res.logs || [];
      if (logs.length === 0) {
        box.innerHTML = `<div class="p-6 text-center text-xs text-soft-muted">Nenhuma ação registrada ainda.</div>`;
        return;
      }
      box.innerHTML = logs.map(l => `
        <div class="bg-white rounded-2xl border border-soft-border px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
          <div>
            <span class="font-bold text-soft-pink-deep">${l.acao}</span>
            <span class="text-soft-muted"> • ${l.detalhes}</span>
          </div>
          <span class="text-[11px] text-soft-faint font-semibold shrink-0">${l.admin} • ${l.dataHora}</span>
        </div>`).join("");
    } catch (err) {
      box.innerHTML = `<div class="p-6 text-center text-xs font-bold text-soft-pink-deep">Erro: ${err.message}</div>`;
    }
  }

  /* ==========================================
     VINCULAÇÃO DE CONTAS (EXCLUSIVO SUPERADMIN)
     ========================================== */
  async function carregarVinculosAdmin() {
    const wrap = document.getElementById("admVinculosSuperBox");
    const listaEl = document.getElementById("admVinculosLista");
    const selAdm = document.getElementById("admVincSelectAdmin");
    const selUsr = document.getElementById("admVincSelectConta");
    if (!wrap || !listaEl) return;

    if (!isSuperAdmin()) {
      wrap.classList.add("hidden");
      return;
    }

    wrap.classList.remove("hidden");
    listaEl.innerHTML = `<div class="py-4 text-center text-xs text-soft-muted">Carregando vínculos...</div>`;

    try {
      const res = await postApi(API_URL_INTER, { action: "adminListarVinculos", token: getTokenInter() });
      if (!res.sucesso) throw new Error(res.erro || "Sem permissão para visualizar vínculos.");

      const admins = Array.isArray(res.admins) ? res.admins : [];
      const contas = Array.isArray(res.contasNormais) ? res.contasNormais : [];

      if (selAdm) {
        selAdm.innerHTML = `<option value="">Selecione a conta administrativa...</option>` +
          admins.map(a => `<option value="${escaparHtml(a.usuario)}">${escaparHtml(a.nome)} (@${escaparHtml(a.usuario)}) — ${escaparHtml(a.cargo)}</option>`).join("");
      }
      if (selUsr) {
        selUsr.innerHTML = `<option value="">Selecione a conta normal (UserId)...</option>` +
          contas.map(c => `<option value="${escaparHtml(c.userId)}">${escaparHtml(c.nome)} (@${escaparHtml(c.handleOficial)}) — ${escaparHtml(c.userId)}</option>`).join("");
      }

      if (admins.length === 0) {
        listaEl.innerHTML = `<div class="py-4 text-center text-xs text-soft-muted">Nenhuma conta administrativa cadastrada.</div>`;
        return;
      }

      listaEl.innerHTML = admins.map(a => {
        const uJs = escaparJs(a.usuario);
        const vinculado = Boolean(a.vinculoAtivo && a.vinculadoUserId);
        return `
          <div class="bg-soft-bg/80 border border-soft-border rounded-2xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div class="space-y-0.5 min-w-0">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="font-display text-xs font-semibold text-soft-ink">${escaparHtml(a.nome)} (@${escaparHtml(a.usuario)})</span>
                ${a.superAdmin ? `<span class="text-[9px] font-bold text-soft-yellow-deep bg-soft-yellow-soft border border-soft-yellow-border px-2 py-0.5 rounded-full">SuperAdmin</span>` : ``}
                ${vinculado
                  ? `<span class="text-[10px] font-bold text-soft-mint-deep bg-soft-mint-soft border border-soft-mint-border px-2 py-0.5 rounded-full">Vinculada a @${escaparHtml(a.vinculadoHandle || a.vinculadoUserId)}</span>`
                  : `<span class="text-[10px] font-bold text-soft-muted bg-white border border-soft-border px-2 py-0.5 rounded-full">Sem vínculo (login legado)</span>`}
              </div>
              ${vinculado ? `<p class="text-[10px] text-soft-faint">UserId: ${escaparHtml(a.vinculadoUserId)} • Em ${escaparHtml(a.vinculadoEm || "—")} por ${escaparHtml(a.vinculadoPor || "SuperAdmin")}</p>` : ``}
            </div>
            ${vinculado ? `
              <button type="button" onclick="AdminPanel.revogarVinculoAdmin('${uJs}')" class="text-[11px] font-bold bg-soft-pink-soft text-soft-pink-deep border border-soft-pink-border px-3 py-1 rounded-xl cursor-pointer shrink-0">
                Revogar vínculo
              </button>` : ``}
          </div>`;
      }).join("");
    } catch (err) {
      listaEl.innerHTML = `<div class="py-4 text-center text-xs font-bold text-soft-pink-deep">${escaparHtml(err.message)}</div>`;
    }
  }

  async function salvarVinculoAdmin(evt) {
    if (evt) evt.preventDefault();
    const usuarioAdmin = (document.getElementById("admVincSelectAdmin")?.value || "").trim();
    const userId = (document.getElementById("admVincSelectConta")?.value || "").trim();
    const motivo = (document.getElementById("admVincMotivo")?.value || "").trim();
    const btn = document.getElementById("btnAdmVincSalvar");

    if (!usuarioAdmin || !userId) {
      mostrarToast("Selecione a conta administrativa e a conta normal para vincular.", "aviso");
      return;
    }

    if (btn) { btn.disabled = true; btn.textContent = "Vinculando..."; }
    try {
      const res = await postApi(API_URL_INTER, {
        action: "adminSalvarVinculo",
        token: getTokenInter(),
        usuarioAdmin,
        userId,
        motivo
      });
      if (!res.sucesso) throw new Error(res.erro || "Erro ao salvar vínculo.");
      const motEl = document.getElementById("admVincMotivo");
      if (motEl) motEl.value = "";
      SoundFX.play("success");
      mostrarToast("Vínculo administrativo salvo com sucesso!", "sucesso");
      carregarVinculosAdmin();
    } catch (err) {
      SoundFX.play("error");
      mostrarToast(err.message, "erro");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Salvar vínculo"; }
    }
  }

  function revogarVinculoAdmin(usuarioAdmin) {
    pedirConfirmacao({
      titulo: `Revogar vínculo de @${usuarioAdmin}?`,
      mensagem: `A conta normal perderá imediatamente o acesso automático ao Painel Admin. As credenciais legadas de @${usuarioAdmin} continuam preservadas.`,
      textoBotao: "Revogar vínculo",
      perigoso: true,
      onConfirm: async () => {
        try {
          const res = await postApi(API_URL_INTER, {
            action: "adminRevogarVinculo",
            token: getTokenInter(),
            usuarioAdmin,
            motivo: "Revogação manual via Painel SuperAdmin"
          });
          if (!res.sucesso) throw new Error(res.erro || "Erro ao revogar vínculo.");
          SoundFX.play("success");
          mostrarToast("Vínculo revogado com sucesso!", "sucesso");
          carregarUsuariosAdmin();
        } catch (err) {
          SoundFX.play("error");
          mostrarToast(err.message, "erro");
        }
      }
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    setTimeout(() => verificarAcessoVinculadoUI(), 600);
  });

  /* ==========================================
     8. ACESSOS / STAFF + PERMISSÕES POR ABA
     ========================================== */
  function marcarTodasPermissoes(marcar) {
    document.querySelectorAll('#admUsrPermsGrid input[type="checkbox"]').forEach(cb => {
      cb.checked = !!marcar;
    });
  }

  function aoSelecionarContaStaff(userId) {
    const conta = contasNormaisStaffCache.find(c => String(c.userId) === String(userId));
    if (!conta) return;
    const fOrig = document.getElementById("admUsrOriginal");
    const fLogin = document.getElementById("admUsrLogin");
    const fNome = document.getElementById("admUsrNome");
    // Se estiver adicionando nova staff, preenche nome e @ automaticamente
    if (!fOrig || !fOrig.value) {
      if (fNome && !fNome.value.trim()) fNome.value = conta.nome || "";
      if (fLogin && !fLogin.value.trim()) fLogin.value = conta.handleOficial || "";
    }
  }

  function limparFormUsuarioAdmin() {
    const fOrig = document.getElementById("admUsrOriginal");
    const fLogin = document.getElementById("admUsrLogin");
    const fNome = document.getElementById("admUsrNome");
    const fCargo = document.getElementById("admUsrCargo");
    const fVinc = document.getElementById("admUsrContaVinculada");
    if (fOrig) fOrig.value = "";
    if (fLogin) fLogin.value = "";
    if (fNome) fNome.value = "";
    if (fCargo) fCargo.value = "";
    if (fVinc) fVinc.value = "";
    const btn = document.getElementById("btnAdmSalvarUsr");
    if (btn) btn.textContent = "Adicionar à Staff";
    marcarTodasPermissoes(true);
  }

  function prepararEdicaoUsuarioAdmin(usuario) {
    const alvo = acessosStaffCache.find(u => String(u.usuario).toLowerCase() === String(usuario).toLowerCase());
    if (!alvo) return;
    const fOrig = document.getElementById("admUsrOriginal");
    if (fOrig) fOrig.value = alvo.usuario || "";
    document.getElementById("admUsrLogin").value = alvo.usuario || "";
    document.getElementById("admUsrNome").value = alvo.nome || "";
    document.getElementById("admUsrCargo").value = alvo.cargo || "Staff";
    const fVinc = document.getElementById("admUsrContaVinculada");
    if (fVinc) fVinc.value = (alvo.vinculoAtivo && alvo.vinculadoUserId) ? alvo.vinculadoUserId : "";

    const perms = Array.isArray(alvo.permissoes) && alvo.permissoes.length ? alvo.permissoes : ["*"];
    const tudo = perms.includes("*");
    document.querySelectorAll('#admUsrPermsGrid input[type="checkbox"]').forEach(cb => {
      cb.checked = tudo || perms.includes(cb.value);
    });
    const btn = document.getElementById("btnAdmSalvarUsr");
    if (btn) btn.textContent = "Salvar Alterações";
    document.getElementById("adm-sec-acessos")?.scrollIntoView({ behavior: "smooth", block: "start" });
    mostrarToast(`Editando ${alvo.nome}. Altere conta, nome, @ ou permissões e clique em Salvar.`, "aviso");
  }

  async function carregarUsuariosAdmin() {
    const box = document.getElementById("admListaUsuarios");
    if (!box) return;
    box.innerHTML = `<div class="p-6 text-center text-xs text-soft-muted">Carregando acessos...</div>`;
    try {
      const res = await postApi(API_URL_INTER, { action: "adminListarUsuarios", token: getTokenInter() });
      if (typeof res.souSuperAdmin === "boolean") {
        sessionStorage.setItem(KEY_ADMIN_SUPER, res.souSuperAdmin ? "1" : "0");
      }

      const superFormWrap = document.getElementById("admUsrFormSuperWrap");
      const vincSel = document.getElementById("admUsrContaVinculada");
      if (superFormWrap) {
        superFormWrap.classList.toggle("hidden", !isSuperAdmin());
      }
      if (vincSel && isSuperAdmin()) {
        contasNormaisStaffCache = Array.isArray(res.contasNormais) ? res.contasNormais : [];
        const valAtual = vincSel.value;
        vincSel.innerHTML = `<option value="">Selecione uma conta cadastrada no site...</option>` +
          contasNormaisStaffCache.map(c => `<option value="${escaparHtml(c.userId)}">${escaparHtml(c.nome)} (@${escaparHtml(c.handleOficial)})</option>`).join("");
        if (valAtual) vincSel.value = valAtual;
      }

      const lista = res.usuarios || [];
      acessosStaffCache = lista;
      box.innerHTML = lista.map(u => {
        const perms = Array.isArray(u.permissoes) && u.permissoes.length ? u.permissoes : ["*"];
        const tudo = perms.includes("*") || perms.length >= TODAS_ABAS_ADMIN.length;
        const badgesPerms = tudo
          ? `<span class="text-[10px] font-bold text-soft-mint-deep bg-soft-mint-soft border border-soft-mint-border px-2 py-0.5 rounded-full">Acesso total</span>`
          : perms.map(p => `<span class="text-[10px] font-bold text-soft-lilac-deep bg-soft-lilac-soft border border-soft-lilac-border px-2 py-0.5 rounded-full">${escaparHtml((META_ABAS[p] && META_ABAS[p].titulo) || p)}</span>`).join(" ");
        const vinculado = Boolean(u.vinculoAtivo && u.vinculadoUserId);
        const badgeVinc = vinculado
          ? `<span class="text-[10px] font-bold text-soft-mint-deep bg-soft-mint-soft border border-soft-mint-border px-2 py-0.5 rounded-full">Vinculada a @${escaparHtml(u.vinculadoHandle || u.vinculadoUserId)}</span>`
          : `<span class="text-[10px] font-bold text-soft-faint bg-soft-bg border border-soft-border px-2 py-0.5 rounded-full">Sem vínculo</span>`;
        const uJs = escaparJs(u.usuario);
        const botoesSuper = isSuperAdmin() ? `
          <div class="flex items-center gap-1.5 shrink-0 flex-wrap">
            <button type="button" onclick="AdminPanel.prepararEdicaoUsuarioAdmin('${uJs}')" class="adm-btn-ghost !py-1.5 !px-3 !text-[11px]">Editar</button>
            ${vinculado ? `<button type="button" onclick="AdminPanel.revogarVinculoAdmin('${uJs}')" class="adm-btn-ghost !py-1.5 !px-3 !text-[11px]">Desvincular</button>` : ``}
            <button type="button" onclick="AdminPanel.excluirUsuarioAdmin('${uJs}')" class="text-[11px] font-bold bg-soft-pink-soft text-soft-pink-deep px-3 py-1.5 rounded-xl cursor-pointer">Remover</button>
          </div>` : ``;
        return `
        <div class="bg-white rounded-2xl border border-soft-border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-card">
          <div class="space-y-1.5 min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <p class="font-display text-sm font-semibold text-soft-ink">${escaparHtml(u.nome)} <span class="text-xs font-normal text-soft-faint">(@${escaparHtml(u.usuario)})</span></p>
              <span class="text-[10px] font-bold text-soft-pink-deep bg-soft-pink-soft border border-soft-pink-border px-2 py-0.5 rounded-full">${escaparHtml(u.cargo)}</span>
              ${u.superAdmin ? `<span class="text-[10px] font-bold text-soft-yellow-deep bg-soft-yellow-soft border border-soft-yellow-border px-2 py-0.5 rounded-full">SuperAdmin</span>` : ``}
              ${badgeVinc}
            </div>
            <div class="flex flex-wrap gap-1">${badgesPerms}</div>
          </div>
          ${botoesSuper}
        </div>`;
      }).join("");
    } catch (err) {
      box.innerHTML = `<div class="p-6 text-center text-xs font-bold text-soft-pink-deep">Erro: ${err.message}</div>`;
    }
  }

  async function salvarUsuarioAdmin() {
    const usuarioOriginal = (document.getElementById("admUsrOriginal")?.value || "").trim();
    const usuario = (document.getElementById("admUsrLogin")?.value || "").trim();
    const nome = (document.getElementById("admUsrNome")?.value || "").trim();
    const cargo = (document.getElementById("admUsrCargo")?.value || "").trim() || "Staff";
    const vinculadoUserId = (document.getElementById("admUsrContaVinculada")?.value || "").trim();
    const btn = document.getElementById("btnAdmSalvarUsr");

    if (!usuarioOriginal && !vinculadoUserId) {
      mostrarToast("Selecione uma conta cadastrada no site para adicionar à staff.", "aviso");
      return;
    }

    const marcadas = Array.from(document.querySelectorAll('#admUsrPermsGrid input[type="checkbox"]:checked')).map(cb => cb.value);
    if (marcadas.length === 0) {
      mostrarToast("Selecione pelo menos uma aba de permissão.", "aviso");
      return;
    }
    const permissoes = marcadas.length >= TODAS_ABAS_ADMIN.length ? ["*"] : marcadas;

    btn.disabled = true;
    btn.textContent = "Salvando...";
    try {
      const res = await postApi(API_URL_INTER, {
        action: "adminSalvarUsuario",
        token: getTokenInter(),
        usuarioOriginal,
        usuario,
        nome,
        cargo,
        permissoes,
        vinculadoUserId
      });
      if (!res.sucesso) throw new Error(res.erro);
      limparFormUsuarioAdmin();
      SoundFX.play("success");
      mostrarToast("Acesso da staff salvo com sucesso!", "sucesso");
      carregarUsuariosAdmin();
    } catch (err) {
      SoundFX.play("error");
      mostrarToast("Erro: " + err.message, "erro");
    } finally {
      btn.disabled = false;
      btn.textContent = usuarioOriginal ? "Salvar Alterações" : "Adicionar à Staff";
    }
  }

  function excluirUsuarioAdmin(usuario) {
    pedirConfirmacao({
      titulo: "Remover acesso?",
      mensagem: `O usuário "${usuario}" não poderá mais entrar no Painel Administrativo.`,
      textoBotao: "Remover acesso",
      perigoso: true,
      onConfirm: async () => {
        try {
          const res = await postApi(API_URL_INTER, { action: "adminExcluirUsuario", token: getTokenInter(), usuario });
          if (!res.sucesso) throw new Error(res.erro);
          SoundFX.play("click");
          mostrarToast("Acesso removido.", "aviso");
          carregarUsuariosAdmin();
        } catch (err) {
          mostrarToast("Erro: " + err.message, "erro");
        }
      }
    });
  }


  /* ==========================================
     ETAPA 5A: CONSULTAR @ (RESTRITO AO ADMIN)
     ========================================== */
  async function consultarHandleAdmin(evt) {
    if (evt) evt.preventDefault();
    const input = document.getElementById("admConsultarInput");
    const handle = String(input?.value || "").trim();
    const btn = document.getElementById("btnAdmConsultar");
    const statusBox = document.getElementById("admConsultarStatus");
    const loading = document.getElementById("loading");
    const painelResumo = document.getElementById("painelResumo");
    const resultados = document.getElementById("resultados");
    const paginacao = document.getElementById("paginacaoContainer");

    if (!handle) {
      SoundFX.play("error");
      mostrarToast("Digite um @ para consultar.", "aviso");
      input?.focus();
      return;
    }

    SoundFX.play("click");
    if (btn) { btn.disabled = true; btn.textContent = "Consultando..."; }
    if (statusBox) { statusBox.classList.add("hidden"); statusBox.innerHTML = ""; }
    if (painelResumo) painelResumo.classList.add("hidden");
    if (paginacao) paginacao.classList.add("hidden");
    if (resultados) resultados.innerHTML = "";
    if (loading) loading.classList.remove("hidden", "is-leaving");

    try {
      const res = await postApi(API_URL_INTER, {
        action: "adminConsultarClaimsPorHandle",
        token: getTokenInter(),
        handle
      });

      if (loading) loading.classList.add("hidden");

      if (!res.sucesso) {
        SoundFX.play("error");
        mostrarToast(res.erro || "Erro ao consultar @.", "erro");
        return;
      }

      admConsultaCarregada = true;
      montarResultadosNoAdmin();
      document.body.classList.add("perfil-mode");

      if (res.avisoNacional) mostrarToast(res.avisoNacional, "aviso");

      const total = typeof aplicarPacoteClaimsAutenticado === "function"
        ? aplicarPacoteClaimsAutenticado(res, { modoAdmin: true })
        : 0;

      if (statusBox) {
        statusBox.classList.remove("hidden");
        if (total === 0) {
          statusBox.innerHTML = `
            <div class="adm-card text-center py-8 space-y-1.5">
              <p class="font-display text-base font-semibold text-soft-ink">Nenhuma caixinha encontrada para @${escaparHtml(res.handle)}</p>
              <p class="text-xs text-soft-muted">Verifique se o @ está escrito exatamente como nas planilhas.</p>
            </div>`;
        } else {
          statusBox.innerHTML = `
            <div class="flex flex-wrap items-center justify-between gap-2 bg-[#FAF7F8] border border-[#EFE4E8] rounded-2xl px-4 py-2.5 text-xs">
              <span class="font-semibold text-soft-muted">Exibindo resultados oficiais para <strong class="text-soft-pink-deep">@${escaparHtml(res.handle)}</strong> (${total} ${total === 1 ? "CEG" : "CEGs"})</span>
              <button type="button" onclick="AdminPanel.limparConsultaAdmin()" class="text-[11px] font-bold text-soft-muted hover:text-soft-pink-deep cursor-pointer">Limpar busca</button>
            </div>`;
        }
      }
    } catch (err) {
      if (loading) loading.classList.add("hidden");
      SoundFX.play("error");
      mostrarToast("Erro ao consultar: " + err.message, "erro");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Consultar"; }
    }
  }

  function limparConsultaAdmin() {
    admConsultaCarregada = false;
    const input = document.getElementById("admConsultarInput");
    const statusBox = document.getElementById("admConsultarStatus");
    const painelResumo = document.getElementById("painelResumo");
    const resultados = document.getElementById("resultados");
    const paginacao = document.getElementById("paginacaoContainer");
    if (input) input.value = "";
    if (statusBox) { statusBox.classList.add("hidden"); statusBox.innerHTML = ""; }
    if (painelResumo) painelResumo.classList.add("hidden");
    if (paginacao) paginacao.classList.add("hidden");
    if (resultados) resultados.innerHTML = "";
    input?.focus();
  }

  /* ==========================================
     ETAPA 5B: USUÁRIOS CADASTRADOS (CONTAS & RECUPERAÇÃO)
     ========================================== */
  async function carregarUsuariosCadastrados() {
    const listaEl = document.getElementById("admListaUsuariosCadastrados");
    if (!listaEl) return;
    listaEl.innerHTML = `<div class="adm-card text-center py-8 text-xs font-semibold text-soft-muted">Carregando usuários cadastrados...</div>`;

    try {
      const res = await postApi(API_URL_INTER, {
        action: "adminListarContasUsuarios",
        token: getTokenInter(),
        filtros: { status: "Todos", busca: "" }
      });
      admUsuariosCache = Array.isArray(res.usuarios) ? res.usuarios : [];
      renderizarUsuariosCadastrados();
    } catch (err) {
      listaEl.innerHTML = `<div class="adm-card text-center py-8 text-xs font-bold text-soft-pink-deep">Erro ao carregar usuários: ${escaparHtml(err.message)}</div>`;
    }
  }

  function filtrarUsuariosStatus(status) {
    SoundFX.play("filter");
    admUsuariosStatusFiltro = status;
    renderizarUsuariosCadastrados();
  }

  function buscarUsuariosCadastrados(texto) {
    admUsuariosBusca = String(texto || "").trim().toLowerCase();
    renderizarUsuariosCadastrados();
  }

  function renderizarUsuariosCadastrados() {
    const listaEl = document.getElementById("admListaUsuariosCadastrados");
    const countEl = document.getElementById("admUsuariosTotalBadge");
    if (!listaEl) return;

    ["Todos", "Ativo", "EmRecuperacao", "Bloqueado"].forEach(st => {
      const b = document.getElementById(`adm-usr-st-${st}`);
      if (!b) return;
      const ativo = st === admUsuariosStatusFiltro;
      b.className = ativo
        ? "text-xs font-bold px-3.5 py-1.5 rounded-full bg-soft-pink text-white cursor-pointer"
        : "text-xs font-bold px-3.5 py-1.5 rounded-full bg-white text-soft-muted hover:bg-soft-pink-soft border border-soft-border cursor-pointer";
    });

    const filtrados = admUsuariosCache.filter(u => {
      if (admUsuariosStatusFiltro !== "Todos" && u.statusConta !== admUsuariosStatusFiltro) return false;
      if (admUsuariosBusca) {
        const alvo = `${u.nome} @${u.handleOficial} ${u.email} ${u.userId}`.toLowerCase();
        if (!alvo.includes(admUsuariosBusca)) return false;
      }
      return true;
    });

    if (countEl) countEl.textContent = `${filtrados.length} de ${admUsuariosCache.length}`;

    if (filtrados.length === 0) {
      listaEl.innerHTML = `<div class="adm-card text-center py-8 text-xs font-semibold text-soft-muted">Nenhum usuário encontrado neste filtro.</div>`;
      return;
    }

    listaEl.innerHTML = filtrados.map(u => {
      const stBadge = u.statusConta === "Ativo"
        ? `<span class="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-soft-mint-soft text-soft-mint-deep border border-soft-mint-border">Ativo</span>`
        : u.statusConta === "EmRecuperacao"
          ? `<span class="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-soft-yellow-soft text-soft-yellow-deep border border-soft-yellow-border">Em recuperação</span>`
          : `<span class="text-[10px] font-bold px-2.5 py-0.5 rounded-full inad-badge-multa border">Bloqueado</span>`;

      const uidJs = String(u.userId || "").replace(/'/g, "\\'");
      const handleJs = String(u.handleOficial || "").replace(/'/g, "\\'");
      const stJs = String(u.statusConta || "Ativo").replace(/'/g, "\\'");

      return `
        <div class="adm-user-card">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="font-display text-sm font-semibold text-soft-ink">${escaparHtml(u.nome || "Sem nome")}</span>
                <span class="text-xs font-bold text-soft-pink-deep bg-soft-pink-soft border border-soft-pink-border px-2.5 py-0.5 rounded-full">@${escaparHtml(u.handleOficial)}</span>
                ${stBadge}
              </div>
              <p class="text-[11px] font-semibold text-soft-muted mt-1 break-all">
                ${u.email ? escaparHtml(u.email) : "<span class='italic text-soft-faint'>Sem e-mail (em recuperação)</span>"}
                ${u.whatsapp ? ` · ${escaparHtml(u.whatsapp)}` : ""}
              </p>
              <p class="text-[10px] font-semibold text-soft-faint mt-1">
                Entrada: ${escaparHtml(u.primeiroLoginEm || u.criadoEm || "—")} · Último login: ${escaparHtml(u.ultimoLoginEm || "—")} · ID: ${escaparHtml(u.userId)}
              </p>
              ${u.motivoStatus ? `<p class="text-[11px] font-semibold text-soft-yellow-deep mt-1">Motivo: ${escaparHtml(u.motivoStatus)}</p>` : ""}
            </div>

            <div class="flex flex-wrap items-center gap-1.5 w-full sm:w-auto min-w-0 max-w-full">
              <button type="button" onclick="AdminPanel.abrirModalVerPerfilAdmin('${uidJs}')" class="adm-btn-ghost !py-1.5 !px-3 !text-[11px]">
                Ver perfil
              </button>
              <button type="button" onclick="AdminPanel.consultarHandleRapido('${handleJs}')" class="adm-btn-ghost !py-1.5 !px-3 !text-[11px]">
                Ver Claims
              </button>
              <button type="button" onclick="AdminPanel.abrirModalRecuperacaoAdmin('${uidJs}', '${handleJs}')" class="adm-btn-ghost !py-1.5 !px-3 !text-[11px]">
                Recuperar conta
              </button>
              <button type="button" onclick="AdminPanel.abrirModalCorrigirHandleAdmin('${uidJs}', '${handleJs}')" class="adm-btn-ghost !py-1.5 !px-3 !text-[11px]">
                Corrigir @
              </button>
              <button type="button" onclick="AdminPanel.alternarStatusContaAdmin('${uidJs}', '${handleJs}', '${stJs}')" class="adm-btn-ghost !py-1.5 !px-3 !text-[11px]">
                ${u.statusConta === "Bloqueado" ? "Reativar" : "Bloquear"}
              </button>
            </div>
          </div>
        </div>`;
    }).join("");
  }

  function abrirModalVerPerfilAdmin(uid) {
    const u = admUsuariosCache.find(x => String(x.userId) === String(uid));
    if (!u) { mostrarToast("Usuário não encontrado.", "aviso"); return; }

    const p = u.perfil || {};
    const bannerEl = document.getElementById("admVpBanner");
    const avatarEl = document.getElementById("admVpAvatar");
    const nomeEl = document.getElementById("admVpNome");
    const handleEl = document.getElementById("admVpHandle");
    const statusEl = document.getElementById("admVpStatus");
    const bioEl = document.getElementById("admVpBio");
    const metaEl = document.getElementById("admVpMeta");
    const btnClaims = document.getElementById("admVpBtnClaims");

    if (bannerEl) {
      bannerEl.innerHTML = p.bannerUrl
        ? `<img src="${escaparHtml(p.bannerUrl)}" alt="Banner" class="w-full h-full object-cover" referrerpolicy="no-referrer">`
        : "";
    }
    if (avatarEl) {
      const iniciais = String(u.nome || u.handleOficial || "BH").trim().slice(0, 2).toUpperCase();
      avatarEl.innerHTML = p.avatarUrl
        ? `<img src="${escaparHtml(p.avatarUrl)}" alt="Avatar" class="w-full h-full object-cover" referrerpolicy="no-referrer">`
        : `<span class="font-display text-xl font-semibold text-soft-pink-deep">${escaparHtml(iniciais)}</span>`;
    }
    if (nomeEl) nomeEl.textContent = u.nome || "Sem nome";
    if (handleEl) handleEl.textContent = "@" + String(u.handleOficial || "").replace(/^@+/, "");
    if (statusEl) statusEl.textContent = u.statusConta || "Ativo";
    if (bioEl) {
      bioEl.textContent = p.bio ? p.bio : "Sem biografia cadastrada.";
      bioEl.classList.toggle("italic", !p.bio);
    }

    const temaNomes = { pink: "Rosa", lilac: "Lilás", blue: "Azul", mint: "Menta", yellow: "Amarelo" };
    const siteTemaNome = p.temaSite === "dark" ? "Modo escuro" : "Modo claro";
    if (metaEl) {
      metaEl.innerHTML = `
        <div><span class="text-soft-faint">E-mail:</span> <strong class="text-soft-ink break-all">${escaparHtml(u.email || "—")}</strong></div>
        <div><span class="text-soft-faint">WhatsApp:</span> <strong class="text-soft-ink">${escaparHtml(u.whatsapp || "—")}</strong></div>
        <div><span class="text-soft-faint">Na BigHug desde:</span> <strong class="text-soft-ink">${escaparHtml(u.primeiroLoginEm || u.criadoEm || "—")}</strong></div>
        <div><span class="text-soft-faint">Último login:</span> <strong class="text-soft-ink">${escaparHtml(u.ultimoLoginEm || "—")}</strong></div>
        <div><span class="text-soft-faint">Tema do perfil:</span> <strong class="text-soft-ink">${escaparHtml(temaNomes[p.temaCor] || "Rosa")} · ${siteTemaNome}</strong></div>
        <div><span class="text-soft-faint">ID:</span> <strong class="text-soft-ink">${escaparHtml(u.userId || "—")}</strong></div>
      `;
    }
    if (btnClaims) {
      btnClaims.onclick = () => {
        fecharModalSuave("modalAdminVerPerfil");
        consultarHandleRapido(u.handleOficial);
      };
    }

    abrirModalSuave("modalAdminVerPerfil");
  }

  function consultarHandleRapido(handle) {
    trocarAba("consultar");
    const input = document.getElementById("admConsultarInput");
    if (input) input.value = "@" + String(handle || "").replace(/^@+/, "");
    consultarHandleAdmin(null);
  }

  function abrirModalRecuperacaoAdmin(uid, handle) {
    admRecUserId = uid;
    admRecHandle = handle;
    const sub = document.getElementById("admRecSub");
    const formWrap = document.getElementById("admRecFormWrap");
    const resWrap = document.getElementById("admRecResultadoWrap");
    const motivoEl = document.getElementById("admRecMotivo");
    if (sub) sub.textContent = `Conta: @${handle} (${uid})`;
    if (motivoEl) motivoEl.value = "";
    if (formWrap) formWrap.classList.remove("hidden");
    if (resWrap) resWrap.classList.add("hidden");
    abrirModalSuave("modalAdminRecuperarConta");
  }

  async function executarRecuperacaoAdmin(evt) {
    if (evt) evt.preventDefault();
    const motivo = String(document.getElementById("admRecMotivo")?.value || "").trim() || "Recuperação administrativa";
    const btn = document.getElementById("btnAdmRecGerar");
    if (btn) { btn.disabled = true; btn.textContent = "Gerando código..."; }

    try {
      const res = await postApi(API_URL_INTER, {
        action: "adminIniciarRecuperacaoConta",
        token: getTokenInter(),
        userId: admRecUserId,
        handle: admRecHandle,
        motivo
      });
      if (!res.sucesso) {
        SoundFX.play("error");
        mostrarToast(res.erro || "Erro ao iniciar recuperação.", "erro");
        return;
      }

      document.getElementById("admRecFormWrap")?.classList.add("hidden");
      document.getElementById("admRecResultadoWrap")?.classList.remove("hidden");
      const codEl = document.getElementById("admRecCodigoGerado");
      if (codEl) codEl.textContent = res.codigoRecuperacao || "";
      SoundFX.play("success");
      mostrarToast("Recuperação iniciada! Sessões antigas foram revogadas.", "sucesso");
      carregarUsuariosCadastrados();
    } catch (err) {
      SoundFX.play("error");
      mostrarToast("Erro: " + err.message, "erro");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Gerar código de recuperação"; }
    }
  }

  function copiarCodigoRecuperacaoAdmin() {
    const cod = document.getElementById("admRecCodigoGerado")?.textContent || "";
    if (!cod) return;
    navigator.clipboard?.writeText(cod).then(() => {
      SoundFX.play("click");
      mostrarToast("Código copiado! Envie para a titular.", "sucesso");
    });
  }

  function abrirModalCorrigirHandleAdmin(uid, handleAtual) {
    admCorrUserId = uid;
    const sub = document.getElementById("admCorrSub");
    const inp = document.getElementById("admCorrNovoHandle");
    const mot = document.getElementById("admCorrMotivo");
    if (sub) sub.textContent = `Atual: @${handleAtual} (${uid})`;
    if (inp) inp.value = handleAtual;
    if (mot) mot.value = "";
    abrirModalSuave("modalAdminCorrigirHandle");
  }

  async function executarCorrigirHandleAdmin(evt) {
    if (evt) evt.preventDefault();
    const novoHandle = String(document.getElementById("admCorrNovoHandle")?.value || "").trim();
    const motivo = String(document.getElementById("admCorrMotivo")?.value || "").trim();
    const btn = document.getElementById("btnAdmCorrSalvar");
    if (!novoHandle) return;

    if (btn) { btn.disabled = true; btn.textContent = "Salvando..."; }
    try {
      const res = await postApi(API_URL_INTER, {
        action: "adminCorrigirHandleUsuario",
        token: getTokenInter(),
        userId: admCorrUserId,
        novoHandle,
        motivo
      });
      if (!res.sucesso) {
        SoundFX.play("error");
        mostrarToast(res.erro || "Erro ao corrigir @.", "erro");
        return;
      }
      fecharModalSuave("modalAdminCorrigirHandle");
      SoundFX.play("success");
      mostrarToast(`@ atualizado para @${res.handleOficial}!`, "sucesso");
      carregarUsuariosCadastrados();
    } catch (err) {
      SoundFX.play("error");
      mostrarToast("Erro: " + err.message, "erro");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Salvar novo @"; }
    }
  }

  function alternarStatusContaAdmin(uid, handle, statusAtual) {
    const novoStatus = statusAtual === "Bloqueado" ? "Ativo" : "Bloqueado";
    const acaoTxt = novoStatus === "Bloqueado" ? "bloquear" : "reativar";
    pedirConfirmacao(
      `${novoStatus === "Bloqueado" ? "Bloquear" : "Reativar"} conta`,
      `Deseja ${acaoTxt} a conta @${handle}? ${novoStatus === "Bloqueado" ? "A sessão ativa será encerrada imediatamente." : ""}`,
      async () => {
        const res = await postApi(API_URL_INTER, {
          action: "adminAlterarStatusContaUsuario",
          token: getTokenInter(),
          userId: uid,
          status: novoStatus,
          motivo: novoStatus === "Bloqueado" ? "Bloqueado pela Staff" : ""
        });
        if (!res.sucesso) throw new Error(res.erro || "Erro ao alterar status.");
        mostrarToast(`Conta @${handle} marcada como ${novoStatus}.`, "sucesso");
        carregarUsuariosCadastrados();
      },
      novoStatus === "Bloqueado"
    );
  }

  return {
    getTokenInter, getTokenNac, postApi, lerArquivoBase64, pedirConfirmacao,
    consultarHandleAdmin, limparConsultaAdmin, consultarHandleRapido,
    carregarUsuariosCadastrados, filtrarUsuariosStatus, buscarUsuariosCadastrados,
    abrirModalRecuperacaoAdmin, executarRecuperacaoAdmin, copiarCodigoRecuperacaoAdmin,
    abrirModalCorrigirHandleAdmin, executarCorrigirHandleAdmin, alternarStatusContaAdmin,
    abrir, fazerLogin, sair, verSite, trocarAba, executarConfirmacao, formatarWhatsappInput,
    carregarComprovantes, visualizarComprovante, aprovarComprovante, rejeitarComprovante,
    inicializarAbaFotos, carregarFotosCegAdmin, enviarFotoCeg, renomearFotoCeg, excluirFotoCeg,
    inicializarAbaSobras, filtrarCegSobra, buscarCegSobra, selecionarCegSobra, limparFormSobra,
    prepararEdicaoSobra, salvarSobraAdmin, carregarSobrasAdmin, filtrarSobrasAdmin, alterarStatusSobra,
    carregarRepassesJoinersAdmin, filtrarRepassesJoinersAdmin, abrirModalAprovarRepasseJoiner,
    salvarModalRepasseJoiner, alterarStatusRepasseJoiner,
    carregarRepassesAdmin, filtrarRepassesAdmin, salvarRepasseAdmin, abrirPreviaRepasse, executarConfirmacaoRepasse,
    carregarEquipeAdmin, prepararEdicaoMembro, limparFormMembro, salvarMembroEquipe, moverMembro, excluirMembro,
    carregarLogsAdmin,
    abrirModalVerPerfilAdmin,
    carregarUsuariosAdmin, salvarUsuarioAdmin, excluirUsuarioAdmin,
    prepararEdicaoUsuarioAdmin, limparFormUsuarioAdmin, marcarTodasPermissoes,
    verificarAcessoVinculadoUI, irParaMeuPerfil, isSuperAdmin,
    aoSelecionarContaStaff, revogarVinculoAdmin
  };
})();
