/* Lógica Principal: Consulta, Navegação entre Páginas, Filtros, Paginação, Pagamentos, Envio e Conteúdo Público */
let cacheDados = [];
let listaFiltradaAtual = [];
let filtroAtual = "todos";
let paginaAtual = 1;
let todosExpandidos = false;
let ultimoTotalCarrinho = 0;
let transicaoGradeTimer = null;
let previewComprovanteDataUrl = null;
let paginaInternaAtual = null;
let feedbacksPublicosCache = [];
let contextoRenderClaims = "publico"; // "perfil" | "admin" | "publico"

function definirContextoRenderClaims(ctx) {
  contextoRenderClaims = (ctx === "perfil" || ctx === "admin") ? ctx : "publico";
}

function obterContextoRenderClaims() {
  return contextoRenderClaims;
}

/* ==========================================
   ETAPA 3: ACOMPANHAMENTO DE ENVIOS (SOMENTE LEITURA)
- Timeout independente para nunca travar a consulta principal
- Correspondência estrita (bloqueia duplicidade ou divergência)
   ========================================== */
const TIMEOUT_ACOMPANHAMENTO_MS = 4500;

function escaparHtmlEnvio(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizarChaveEnvio(str) {
  return String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function formatarDataDMY(texto, vencimentoIso) {
  const s = String(texto || "").trim();
  const iso = String(vencimentoIso || "").trim();

  const mFull = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (mFull) {
    const ano = mFull[3].length === 2 ? `20${mFull[3]}` : mFull[3];
    return `${mFull[1].padStart(2, "0")}/${mFull[2].padStart(2, "0")}/${ano}`;
  }

  const mIso = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (mIso) {
    return `${mIso[3]}/${mIso[2]}/${mIso[1]}`;
  }

  const mShort = s.match(/(\d{1,2})\/(\d{1,2})/);
  if (mShort) {
    return `${mShort[1].padStart(2, "0")}/${mShort[2].padStart(2, "0")}`;
  }

  return "";
}

async function buscarAcompanhamentoEnvios(handleInput) {
  if (!API_URL_INTER || !API_URL_INTER.startsWith("https://")) return [];
  const handleLimpo = String(handleInput || "").trim();
  if (!handleLimpo) return [];

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timerId = controller ? setTimeout(() => controller.abort(), TIMEOUT_ACOMPANHAMENTO_MS) : null;

  try {
    const res = await fetch(
      `${API_URL_INTER}?action=acompanhamentoEnvios&user=${encodeURIComponent(handleLimpo)}&t=${Date.now()}`,
      {
        method: "GET",
        redirect: "follow",
        signal: controller ? controller.signal : undefined
      }
    );
    if (!res.ok) return [];
    const json = await res.json();
    return (json && json.sucesso && Array.isArray(json.itens)) ? json.itens : [];
  } catch (err) {
    /* Timeout ou falha silenciosa: consulta principal segue normalmente */
    return [];
  } finally {
    if (timerId) clearTimeout(timerId);
  }
}

function vincularAcompanhamentoAoItem(cegTipo, cegNome, itemNome, listaAcompanhamento) {
  if (!Array.isArray(listaAcompanhamento) || listaAcompanhamento.length === 0) return null;

  const tipoAlvo = String(cegTipo || "").toLowerCase() === "inter" ? "inter" : "nacional";
  const cegAlvo = normalizarChaveEnvio(cegNome);
  const itemAlvo = normalizarChaveEnvio(itemNome);
  if (!cegAlvo || !itemAlvo) return null;

  const statusValidos = ["Envio solicitado", "Aguardando envio", "Enviado"];

  const matches = listaAcompanhamento.filter(a => {
    if (!a || statusValidos.indexOf(String(a.status || "").trim()) === -1) return false;
    const tipoItem = String(a.cegTipo || "").toLowerCase() === "inter" ? "inter" : "nacional";
    if (tipoItem !== tipoAlvo) return false;
    if (normalizarChaveEnvio(a.ceg) !== cegAlvo) return false;
    if (normalizarChaveEnvio(a.item) !== itemAlvo) return false;
    return true;
  });

  /* Correspondência estrita: só exibe se houver exatamente 1 match inequívoco */
  if (matches.length !== 1) return null;
  return matches[0];
}

function aplicarAcompanhamentoNaLista(dadosAgrupados, listaAcompanhamento) {
  if (!Array.isArray(dadosAgrupados)) return;

  dadosAgrupados.forEach(item => {
    item.acompanhamentoEnvio = null;

    if (item.tipo === "inter" && Array.isArray(item.subItens) && item.subItens.length > 0) {
      item.subItens.forEach(sub => {
        sub.acompanhamentoEnvio = vincularAcompanhamentoAoItem("inter", item.ceg, sub.nomeItem, listaAcompanhamento);
      });
      if (item.subItens.length === 1) {
        item.acompanhamentoEnvio = item.subItens[0].acompanhamentoEnvio;
      }
    } else {
      item.acompanhamentoEnvio = vincularAcompanhamentoAoItem("nacional", item.ceg, item.item, listaAcompanhamento);
    }
  });
}

/* ==========================================
   MOTOR FINANCEIRO PÚBLICO (SINGLE SOURCE OF TRUTH)
- Consome os valores exatos do Hub (multas, extensões, prazos e cobranças manuais)
- Garante consistência 100% idêntica entre Admin e Consulta Pública
   ========================================== */
function formatarMoedaCentavosBRL(centavos) {
  return (Math.round(Number(centavos) || 0) / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL"
  });
}

function parseValorStringCentavos(valorStr) {
  const numLimpo = String(valorStr || "")
    .replace(/[^\d,.-]/g, "")
    .replace(/\./g, "")
    .replace(",", ".");
  const n = parseFloat(numLimpo);
  return isNaN(n) ? 0 : Math.round(n * 100);
}

async function buscarSituacaoFinanceiraPublica(handleInput) {
  if (!API_URL_INTER || !API_URL_INTER.startsWith("https://")) return null;
  const handleLimpo = String(handleInput || "").trim();
  if (!handleLimpo) return null;

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timerId = controller ? setTimeout(() => controller.abort(), 15000) : null;

  try {
    const res = await fetch(
      `${API_URL_INTER}?action=situacaoFinanceiraPublica&user=${encodeURIComponent(handleLimpo)}&t=${Date.now()}`,
      { method: "GET", redirect: "follow", signal: controller ? controller.signal : undefined }
    );
    if (!res.ok) return null;
    const json = await res.json();
    return (json && json.sucesso) ? json : null;
  } catch (e) {
    return null;
  } finally {
    if (timerId) clearTimeout(timerId);
  }
}

function aplicarSituacaoFinanceiraPublica(dadosAgrupados, sitFin) {
  if (!Array.isArray(dadosAgrupados)) return;
  const mapa = (sitFin && sitFin.mapaPlanilha) ? sitFin.mapaPlanilha : {};

  function enriquecerParcela(p) {
    if (!p) return;
    if (p.pago) {
      const origC = p.valorOriginalCentavos || parseValorStringCentavos(p.valor);
      p.valorOriginalCentavos = origC;
      p.multaCentavos = 0;
      p.valorAtualizadoCentavos = origC;
      p.temMulta = false;
      p.vencida = false;
      return;
    }

    const info = p.cobrancaId ? mapa[p.cobrancaId] : null;
    if (info) {
      p.valorOriginalCentavos = info.valorOriginalCentavos;
      p.multaCentavos = info.multaCentavos;
      p.valorAtualizadoCentavos = info.valorAtualizadoCentavos;
      p.diasAtraso = info.diasAtraso || 0;
      p.vencida = Boolean(info.vencida);
      p.temMulta = Boolean(info.temMulta && info.multaCentavos > 0);
      p.extensaoAtiva = Boolean(info.extensaoAtiva);
      p.rotuloCaixa = info.rotuloCaixa || p.rotuloCaixa || "";
      p.prazoOriginalTexto = info.prazoOriginalTexto || p.prazo || "";
      p.limiteEfetivoTexto = info.limiteEfetivoTexto || p.prazo || "";
      p.valorOriginalFormatado = formatarMoedaCentavosBRL(info.valorOriginalCentavos);
      p.multaFormatada = formatarMoedaCentavosBRL(info.multaCentavos);
      p.valorAtualizadoFormatado = formatarMoedaCentavosBRL(info.valorAtualizadoCentavos);
    } else {
      const origC = p.valorOriginalCentavos || parseValorStringCentavos(p.valor);
      p.valorOriginalCentavos = origC;
      p.multaCentavos = 0;
      p.valorAtualizadoCentavos = origC;
      p.temMulta = false;
      p.valorOriginalFormatado = formatarMoedaCentavosBRL(origC);
      p.valorAtualizadoFormatado = formatarMoedaCentavosBRL(origC);
    }
  }

  dadosAgrupados.forEach(item => {
    item.cobrancasAdmin = [];
    if (item.tipo === "inter" && Array.isArray(item.subItens) && item.subItens.length > 0) {
      item.subItens.forEach(sub => (sub.parcelas || []).forEach(enriquecerParcela));
      item.parcelas = item.subItens.flatMap(s => s.parcelas || []);
    } else {
      (item.parcelas || []).forEach(enriquecerParcela);
    }
  });

  /* Incorpora cobranças manuais ativas do Admin (sem duplicar com planilhas) */
  const manuais = (sitFin && Array.isArray(sitFin.cobrancasAdmin)) ? sitFin.cobrancasAdmin : [];
  manuais.forEach(m => {
    const parcelaManual = {
      origem: "admin",
      cobrancaId: m.id,
      titulo: `${m.descricao || m.categoriaLabel} [${m.id}]`,
      tituloCurto: m.descricao || m.categoriaLabel,
      categoria: m.categoria,
      categoriaLabel: m.categoriaLabel,
      prazo: m.limiteEfetivoTexto || m.prazoOriginalTexto || "—",
      prazoOriginalTexto: m.prazoOriginalTexto || "",
      limiteEfetivoTexto: m.limiteEfetivoTexto || "",
      valor: formatarMoedaCentavosBRL(m.valorOriginalCentavos),
      valorOriginalCentavos: m.valorOriginalCentavos,
      multaCentavos: m.multaCentavos,
      valorAtualizadoCentavos: m.valorAtualizadoCentavos,
      valorOriginalFormatado: formatarMoedaCentavosBRL(m.valorOriginalCentavos),
      multaFormatada: formatarMoedaCentavosBRL(m.multaCentavos),
      valorAtualizadoFormatado: formatarMoedaCentavosBRL(m.valorAtualizadoCentavos),
      diasAtraso: m.diasAtraso || 0,
      pago: false,
      vencida: Boolean(m.vencida),
      temMulta: Boolean(m.temMulta && m.multaCentavos > 0),
      extensaoAtiva: Boolean(m.extensaoAtiva)
    };

    const alvoTipo = m.cegTipo === "inter" ? "inter" : "nacional";
    const cegNorm = normalizarChaveEnvio(m.cegNome);
    const cardExistente = dadosAgrupados.find(c => c.tipo === alvoTipo && normalizarChaveEnvio(c.ceg) === cegNorm);

    if (cardExistente) {
      cardExistente.cobrancasAdmin.push(parcelaManual);
      cardExistente.parcelas = Array.isArray(cardExistente.parcelas) ? cardExistente.parcelas : [];
      cardExistente.parcelas.push(parcelaManual);
      cardExistente.resumoPago = "A pagar";
    } else {
      dadosAgrupados.push({
        ceg: m.cegNome,
        tipo: alvoTipo,
        user: sitFin.handle ? `@${sitFin.handle}` : "",
        item: m.descricao || m.categoriaLabel,
        statusCeg: "Cobrança pendente",
        prazoGeral: m.limiteEfetivoTexto || m.prazoOriginalTexto || "",
        dataChegada: "",
        prazoEnvio: "",
        statusEnvio: "aguardando_ceg",
        resumoPago: "A pagar",
        parcelas: [parcelaManual],
        cobrancasAdmin: [parcelaManual]
      });
    }
  });

  /* Atualiza resumoPago de todos os cards */
  dadosAgrupados.forEach(item => {
    const temPend = (item.parcelas || []).some(p => !p.pago);
    if ((item.parcelas || []).length > 0) {
      item.resumoPago = temPend ? "A pagar" : "Pago";
    }
  });
}

function copiarCodigoRastreio(codigo, botaoEl) {
  const texto = String(codigo || "").trim();
  if (!texto) return;

  const finalizarFeedback = () => {
    if (typeof SoundFX !== "undefined") SoundFX.play("click");
    if (typeof mostrarToast === "function") mostrarToast("Código de rastreio copiado!", "sucesso");
    if (botaoEl) {
      const original = botaoEl.textContent;
      botaoEl.textContent = "Copiado!";
      setTimeout(() => { botaoEl.textContent = original; }, 1600);
    }
  };

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(texto).then(finalizarFeedback).catch(() => {});
  } else {
    const temp = document.createElement("textarea");
    temp.value = texto;
    temp.style.position = "fixed";
    temp.style.opacity = "0";
    document.body.appendChild(temp);
    temp.select();
    try { document.execCommand("copy"); finalizarFeedback(); } catch (e) {}
    document.body.removeChild(temp);
  }
}

function renderizarBlocoAcompanhamentoEnvio(acomp, compacto = false) {
  if (!acomp || !acomp.status) return "";

  const status = String(acomp.status).trim();
  const espaco = compacto ? "mt-2 mb-2.5" : "mt-2.5";

  /* ESTADO 1 — Envio solicitado */
  if (status === "Envio solicitado") {
    const pos = parseInt(acomp.posicaoFila, 10);
    const gom = String(acomp.gom || "").trim();
    const temFila = !isNaN(pos) && pos > 0 && (gom === "Haney" || gom === "Rena" || gom === "Cris");

    return `
      <div onclick="event.stopPropagation()" class="envio-track-box envio-track-solicitado ${espaco} rounded-2xl px-3.5 py-2.5 text-xs">
        <div class="flex items-start gap-2">
          <span class="mt-0.5 shrink-0">${SOFT_ICONS.letter}</span>
          <div class="min-w-0 space-y-0.5">
            <p class="font-bold text-soft-yellow-deep leading-snug">Envio solicitado</p>
            <p class="text-[11px] font-semibold text-soft-ink/85">Aguarde a cotação.</p>
            ${temFila ? `<p class="text-[11px] font-bold text-soft-yellow-deep">Seu lugar no formulário (${escaparHtmlEnvio(gom)}): ${pos}</p>` : ``}
          </div>
        </div>
      </div>`;
  }

  /* ESTADO 2 — Aguardando envio (sem posição na fila) */
  if (status === "Aguardando envio") {
    return `
      <div onclick="event.stopPropagation()" class="envio-track-box envio-track-aguardando ${espaco} rounded-2xl px-3.5 py-2.5 text-xs">
        <div class="flex items-center gap-2">
          <span class="shrink-0">${SOFT_ICONS.parcel}</span>
          <p class="font-bold text-soft-blue-deep leading-snug">Aguardando envio</p>
        </div>
      </div>`;
  }

  /* ESTADO 3 — Enviado */
  if (status === "Enviado") {
    const codRaw = String(acomp.codigoRastreio || "").trim();
    const codLower = codRaw.toLowerCase();
    const codigoValido = (codRaw && codRaw !== "-" && codLower !== "x" && codLower !== "n/a" && codLower.indexOf("shopee") === -1)
      ? codRaw
      : "";
    const ehShopee = !codigoValido && String(acomp.metodoEnvio || "").toLowerCase().indexOf("shopee") !== -1;

    if (codigoValido) {
      const codJs = codigoValido.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
      return `
        <div onclick="event.stopPropagation()" class="envio-track-box envio-track-enviado ${espaco} rounded-2xl px-3.5 py-2.5 text-xs">
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-start gap-2 min-w-0">
              <span class="mt-0.5 shrink-0">${SOFT_ICONS.truck}</span>
              <div class="min-w-0 space-y-0.5">
                <p class="font-bold text-soft-mint-deep leading-snug">Enviado</p>
                <p class="text-[11px] font-semibold text-soft-ink break-all">
                  Código de rastreio: <strong class="font-bold text-soft-mint-deep">${escaparHtmlEnvio(codigoValido)}</strong>
                </p>
              </div>
            </div>
            <button
              type="button"
              onclick="event.stopPropagation(); copiarCodigoRastreio('${codJs}', this)"
              class="envio-copy-btn shrink-0 text-[10px] font-bold px-2.5 py-1 rounded-full cursor-pointer">
              Copiar
            </button>
          </div>
        </div>`;
    }

    if (ehShopee) {
      return `
        <div onclick="event.stopPropagation()" class="envio-track-box envio-track-enviado ${espaco} rounded-2xl px-3.5 py-2.5 text-xs">
          <div class="flex items-start gap-2">
            <span class="mt-0.5 shrink-0">${SOFT_ICONS.truck}</span>
            <p class="font-bold text-soft-mint-deep leading-snug">Enviado · Método: Shopee (rastreio disponível no aplicativo)</p>
          </div>
        </div>`;
    }

    return `
      <div onclick="event.stopPropagation()" class="envio-track-box envio-track-enviado ${espaco} rounded-2xl px-3.5 py-2.5 text-xs">
        <div class="flex items-center gap-2">
          <span class="shrink-0">${SOFT_ICONS.truck}</span>
          <p class="font-bold text-soft-mint-deep leading-snug">Enviado</p>
        </div>
      </div>`;
  }

  return "";
}

document.addEventListener("DOMContentLoaded", () => {
  const mapaFiltroIcones = {
    todos: SOFT_ICONS.bag,
    nacionais: SOFT_ICONS.house,
    inters: SOFT_ICONS.plane,
    pendentes: SOFT_ICONS.clock,
    nagom: SOFT_ICONS.parcel,
    recebidos: SOFT_ICONS.truck
  };
  Object.keys(mapaFiltroIcones).forEach(k => {
    const el = document.getElementById(`icon-filtro-${k}`);
    if (el) el.innerHTML = mapaFiltroIcones[k];
  });

  SoundFX.init();
  configurarGestosLightbox();
});

/* Atalhos de teclado globais */
document.addEventListener("keydown", (e) => {
  const lb = document.getElementById("lightboxOverlay");
  if (lb && !lb.classList.contains("hidden")) {
    if (e.key === "Escape") fecharLightbox();
    else if (e.key === "ArrowRight") navegarLightbox(1);
    else if (e.key === "ArrowLeft") navegarLightbox(-1);
    else if (e.key === "+" || e.key === "=") ajustarZoomLightbox(0.5);
    else if (e.key === "-") ajustarZoomLightbox(-0.5);
    else if (e.key === "0") resetarZoomLightbox();
    return;
  }

  if (e.key === "Escape") {
    fecharModalPagamento();
    fecharModalFoto();
    fecharModalEnvio();
    fecharModalRegras();
    fecharModalSuave("modalAdminLogin");
    fecharModalSuave("modalAdminConfirm");
    fecharModalSuave("modalVerComprovante");
    fecharModalSuave("modalAnunciarRepasse");
    fecharModalSuave("modalAdminAprovarRepasse");
    fecharModalSuave("modalAdminDetalheInadimplencia");
    fecharModalSuave("modalAdminExtensaoPrazo");
    fecharModalSuave("modalAdminNovaCobranca");
    fecharModalSuave("modalAdminEditarLote");
    fecharModalSuave("modalAdminEditarCobranca");
    fecharModalSuave("modalAdminDefinirPrazoLote");
    fecharModalSuave("modalAuthCadastro");
    fecharModalSuave("modalAuthLogin");
    fecharModalSuave("modalAuthRecuperacao");
  }
});

/* ==========================================
   NAVEGAÇÃO ENTRE PÁGINAS INTERNAS (SPA)
   ========================================== */
async function abrirPaginaInterna(pagina) {
  SoundFX.play("click");

  document.body.classList.remove("admin-mode", "perfil-mode");
  if (typeof AdminPanel !== "undefined" && typeof AdminPanel.restaurarResultadosParaHome === "function") {
    AdminPanel.restaurarResultadosParaHome();
  }

  const hero = document.getElementById("heroSection");
  const estadoInicial = document.getElementById("estadoInicial");
  const paginaInterna = document.getElementById("paginaInterna");
  const painelAdmin = document.getElementById("painelAdmin");
  const viewPerfil = document.getElementById("view-perfil");
  const painelResumo = document.getElementById("painelResumo");
  const resultadosDiv = document.getElementById("resultados");
  const paginacaoContainer = document.getElementById("paginacaoContainer");
  const views = ["vendas", "claims", "equipe", "feedbacks", "masterlist"];

  if (painelAdmin && !painelAdmin.classList.contains("hidden")) {
    painelAdmin.classList.add("hidden");
  }
  if (viewPerfil && !viewPerfil.classList.contains("hidden")) {
    viewPerfil.classList.add("hidden");
  }
  if (painelResumo && !painelResumo.classList.contains("hidden")) {
    painelResumo.classList.add("hidden");
  }
  if (paginacaoContainer && !paginacaoContainer.classList.contains("hidden")) {
    paginacaoContainer.classList.add("hidden");
  }
  if (resultadosDiv) {
    resultadosDiv.innerHTML = "";
  }
  if (hero && !hero.classList.contains("hidden")) {
    hero.classList.add("is-leaving");
  }
  if (estadoInicial && !estadoInicial.classList.contains("hidden")) {
    estadoInicial.classList.add("is-leaving");
  }

  await aguardar(180);

  if (hero) {
    hero.classList.add("hidden");
    hero.classList.remove("is-leaving");
  }
  if (estadoInicial) {
    estadoInicial.classList.add("hidden");
    estadoInicial.classList.remove("is-leaving");
  }

  views.forEach(v => {
    const el = document.getElementById(`view-${v}`);
    if (el) el.classList.toggle("hidden", v !== pagina);
  });

  paginaInternaAtual = pagina;

  if (paginaInterna) {
    paginaInterna.classList.remove("hidden", "is-leaving");
    const cards = paginaInterna.querySelectorAll(`#view-${pagina} .ceg-card-enter`);
    cards.forEach((c) => {
      c.style.animation = "none";
      void c.offsetWidth;
      c.style.animation = "";
    });
  }

  if (pagina === "vendas" && typeof VendasPublico !== "undefined") VendasPublico.inicializar();
  if (pagina === "repasses" && typeof RepassesPublico !== "undefined") RepassesPublico.inicializar();
  if (pagina === "equipe") carregarEquipePublica();
  if (pagina === "feedbacks") carregarFeedbacksPublicos();
  if (pagina === "masterlist" && typeof MasterlistPublico !== "undefined") MasterlistPublico.inicializar();
  if (pagina === "claims" && typeof ClaimsPublico !== "undefined") ClaimsPublico.inicializar();

  window.scrollTo({ top: 0, behavior: prefereMovimentoReduzido() ? "auto" : "smooth" });
}

/* ==========================================
   VOLTAR À TELA INICIAL / NOVA CONSULTA
   ========================================== */
async function voltarParaInicio() {
  const hero = document.getElementById("heroSection");
  const estadoInicial = document.getElementById("estadoInicial");
  const paginaInterna = document.getElementById("paginaInterna");
  const painelAdmin = document.getElementById("painelAdmin");
  const viewPerfil = document.getElementById("view-perfil");
  const barraVoltar = document.getElementById("barraVoltarResultados");
  const painelResumo = document.getElementById("painelResumo");
  const resultadosDiv = document.getElementById("resultados");
  const paginacaoContainer = document.getElementById("paginacaoContainer");
  const inputEl = document.getElementById("userInput");

  document.body.classList.remove("admin-mode", "perfil-mode");
  if (typeof AdminPanel !== "undefined" && typeof AdminPanel.restaurarResultadosParaHome === "function") {
    AdminPanel.restaurarResultadosParaHome();
  }

  const jaNoInicio =
    hero && !hero.classList.contains("hidden") &&
    estadoInicial && !estadoInicial.classList.contains("hidden") &&
    (!paginaInterna || paginaInterna.classList.contains("hidden")) &&
    (!painelAdmin || painelAdmin.classList.contains("hidden")) &&
    (!viewPerfil || viewPerfil.classList.contains("hidden"));

  if (jaNoInicio) {
    window.scrollTo({ top: 0, behavior: prefereMovimentoReduzido() ? "auto" : "smooth" });
    return;
  }

  SoundFX.play("back");

  if (painelAdmin && !painelAdmin.classList.contains("hidden")) {
    painelAdmin.classList.add("is-leaving");
  }
  if (viewPerfil && !viewPerfil.classList.contains("hidden")) {
    viewPerfil.classList.add("is-leaving");
  }
  if (paginaInterna && !paginaInterna.classList.contains("hidden")) {
    paginaInterna.classList.add("is-leaving");
  }
  if (barraVoltar && !barraVoltar.classList.contains("hidden")) {
    barraVoltar.classList.add("is-leaving");
  }
  if (painelResumo && !painelResumo.classList.contains("hidden")) {
    painelResumo.classList.add("is-leaving");
  }
  if (paginacaoContainer && !paginacaoContainer.classList.contains("hidden")) {
    paginacaoContainer.classList.add("is-leaving");
  }

  const cardsAtuais = resultadosDiv.querySelectorAll(".ceg-card, [data-empty-state]");
  cardsAtuais.forEach((card, i) => {
    card.style.setProperty("--exit-delay", `${Math.min(i * 18, 90)}ms`);
    card.classList.add("ceg-card-exit");
  });

  await aguardar(220);

  if (painelAdmin) {
    painelAdmin.classList.add("hidden");
    painelAdmin.classList.remove("is-leaving");
  }
  if (viewPerfil) {
    viewPerfil.classList.add("hidden");
    viewPerfil.classList.remove("is-leaving");
  }
  if (paginaInterna) {
    paginaInterna.classList.add("hidden");
    paginaInterna.classList.remove("is-leaving");
  }
  paginaInternaAtual = null;

  if (barraVoltar) {
    barraVoltar.classList.add("hidden");
    barraVoltar.classList.remove("is-leaving");
  }
  if (painelResumo) {
    painelResumo.classList.add("hidden");
    painelResumo.classList.remove("is-leaving");
  }
  if (paginacaoContainer) {
    paginacaoContainer.classList.add("hidden");
    paginacaoContainer.classList.remove("is-leaving");
  }
  alternarBannerNaGom(false);
  resultadosDiv.innerHTML = "";

  if (hero) {
    hero.classList.remove("hidden", "is-leaving");
  }

  if (estadoInicial) {
    estadoInicial.classList.remove("hidden", "is-leaving");
    const cardsIniciais = estadoInicial.querySelectorAll(".welcome-card-anim");
    cardsIniciais.forEach((c, idx) => {
      c.style.setProperty("--delay", `${idx * 55}ms`);
      c.style.animation = "none";
      void c.offsetWidth;
      c.style.animation = "";
    });
  }

  if (typeof BigHugAuth !== "undefined" && typeof BigHugAuth.atualizarHeroConta === "function") {
    BigHugAuth.atualizarHeroConta();
  }

  window.scrollTo({ top: 0, behavior: prefereMovimentoReduzido() ? "auto" : "smooth" });

  if (inputEl) {
    inputEl.value = "";
    setTimeout(() => inputEl.focus(), 180);
  }
}

/* ==========================================
   AGRUPAMENTO & CONSULTA ÀS PLANILHAS
   ========================================== */
function agruparInternacionais(lista) {
  const nacionais = [];
  const intersMapa = {};

  lista.forEach(item => {
    if (item.tipo !== "inter") {
      nacionais.push(item);
    } else {
      const chave = item.ceg;
      if (!intersMapa[chave]) {
        intersMapa[chave] = {
          ...item,
          subItens: [{
            nomeItem: item.item,
            parcelas: item.parcelas || [],
            resumoPago: item.resumoPago
          }]
        };
      } else {
        intersMapa[chave].subItens.push({
          nomeItem: item.item,
          parcelas: item.parcelas || [],
          resumoPago: item.resumoPago
        });

        if (item.resumoPago !== "Pago") {
          intersMapa[chave].resumoPago = "A pagar";
        }
        if (item.statusEnvio === "solicitar") {
          intersMapa[chave].statusEnvio = "solicitar";
        } else if (item.statusEnvio === "solicitado" && intersMapa[chave].statusEnvio !== "solicitar") {
          intersMapa[chave].statusEnvio = "solicitado";
        }
      }
    }
  });

  const intersAgrupadas = Object.values(intersMapa).map(grupo => {
    const qtd = grupo.subItens.length;
    const nomesArray = grupo.subItens.map(s => s.nomeItem);

    let resumoItens = "";
    if (qtd <= 2) {
      resumoItens = `${qtd} ${qtd === 1 ? 'item' : 'itens'} (${nomesArray.join(", ")})`;
    } else {
      const primeiros = nomesArray.slice(0, 2).join(", ");
      resumoItens = `${qtd} itens (${primeiros} ...)`;
    }

    grupo.itemResumo = resumoItens;
    grupo.parcelas = grupo.subItens.flatMap(s => s.parcelas);
    return grupo;
  });

  return [...nacionais, ...intersAgrupadas];
}

function calcularResumoQtdItens(item) {
  if (item.tipo === "inter" && item.subItens && item.subItens.length > 0) {
    const qtd = item.subItens.length;
    const nomes = item.subItens.map(s => s.nomeItem);
    const listaCurta = qtd <= 2 ? nomes.join(", ") : `${nomes.slice(0, 2).join(", ")} +${qtd - 2}`;
    return {
      qtdTexto: `${qtd} ${qtd === 1 ? "item" : "itens"}`,
      descricao: listaCurta
    };
  }

  const raw = String(item.item || "").trim();
  if (/^\d+(?:(?:\s*,\s*|\s+e\s+)\d+)*$/i.test(raw)) {
    const partes = raw.split(/\s*,\s*|\s+e\s+/i).filter(Boolean);
    const qtd = partes.length;
    return {
      qtdTexto: `${qtd} ${qtd === 1 ? "item" : "itens"}`,
      descricao: raw
    };
  }

  return {
    qtdTexto: "Itens",
    descricao: raw || "—"
  };
}

function atualizarContadoresFiltros() {
  const contadores = {
    todos: cacheDados.length,
    nacionais: cacheDados.filter(i => i.tipo === "nacional").length,
    inters: cacheDados.filter(i => i.tipo === "inter").length,
    pendentes: cacheDados.filter(i => i.resumoPago !== "Pago").length,
    nagom: cacheDados.filter(i => i.statusEnvio === "solicitar" || i.statusEnvio === "solicitado").length,
    recebidos: cacheDados.filter(i => i.statusEnvio === "recebido").length
  };
  Object.keys(contadores).forEach(chave => {
    const el = document.getElementById(`count-${chave}`);
    if (el) el.textContent = contadores[chave];
  });
}

async function buscarItens() {
  const inputEl = document.getElementById("userInput");
  if (!inputEl) return;
  const input = inputEl.value.trim();
  const resultadosDiv = document.getElementById("resultados");
  const loading = document.getElementById("loading");
  const painelResumo = document.getElementById("painelResumo");
  const barraVoltar = document.getElementById("barraVoltarResultados");
  const textoUsuario = document.getElementById("textoUsuarioConsultado");
  const estadoInicial = document.getElementById("estadoInicial");
  const paginaInterna = document.getElementById("paginaInterna");
  const painelAdmin = document.getElementById("painelAdmin");
  const paginacaoContainer = document.getElementById("paginacaoContainer");
  const btnBuscar = document.getElementById("btnBuscar");

  if (!input) {
    SoundFX.play("error");
    acionarShake(document.getElementById("searchBoxWrapper"));
    mostrarToast("Digite o seu @ para consultar seus itens.", "aviso");
    inputEl.focus();
    return;
  }

  SoundFX.play("click");
  definirContextoRenderClaims("publico");

  if (painelAdmin && !painelAdmin.classList.contains("hidden")) {
    painelAdmin.classList.add("hidden");
  }
  if (paginaInterna && !paginaInterna.classList.contains("hidden")) {
    paginaInterna.classList.add("hidden");
  }
  if (estadoInicial && !estadoInicial.classList.contains("hidden")) {
    estadoInicial.classList.add("is-leaving");
  }
  if (barraVoltar && !barraVoltar.classList.contains("hidden")) {
    barraVoltar.classList.add("is-leaving");
  }
  if (!painelResumo.classList.contains("hidden")) {
    painelResumo.classList.add("is-leaving");
  }
  if (!paginacaoContainer.classList.contains("hidden")) {
    paginacaoContainer.classList.add("is-leaving");
  }

  if (btnBuscar) {
    btnBuscar.disabled = true;
    btnBuscar.innerHTML = `<svg class="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2.6" stroke-opacity="0.3"/><path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg><span>Buscando...</span>`;
  }

  await aguardar(160);

  if (estadoInicial) {
    estadoInicial.classList.add("hidden");
    estadoInicial.classList.remove("is-leaving");
  }
  if (barraVoltar) {
    barraVoltar.classList.add("hidden");
    barraVoltar.classList.remove("is-leaving");
  }
  painelResumo.classList.add("hidden");
  painelResumo.classList.remove("is-leaving");
  paginacaoContainer.classList.add("hidden");
  paginacaoContainer.classList.remove("is-leaving");
  alternarBannerNaGom(false);
  resultadosDiv.innerHTML = "";

  loading.classList.remove("hidden", "is-leaving");

  try {
    const requisicoes = [
      fetch(`${API_URL_NACIONAL}?user=${encodeURIComponent(input)}&t=${Date.now()}`, { method: "GET", redirect: "follow" })
        .then(r => r.json())
        .then(d => Array.isArray(d) ? d.map(item => ({ ...item, tipo: "nacional" })) : [])
        .catch(() => [])
    ];

    if (API_URL_INTER && API_URL_INTER.startsWith("https://")) {
      requisicoes.push(
        fetch(`${API_URL_INTER}?user=${encodeURIComponent(input)}&t=${Date.now()}`, { method: "GET", redirect: "follow" })
          .then(r => r.json())
          .then(d => Array.isArray(d) ? d.map(item => ({ ...item, tipo: "inter" })) : [])
          .catch(() => [])
      );
    }

    const promessaAcompanhamento = buscarAcompanhamentoEnvios(input);
    const promessaSitFin = buscarSituacaoFinanceiraPublica(input);

    const [resultados, listaAcompanhamento, sitFinanceira] = await Promise.all([
      Promise.all(requisicoes),
      promessaAcompanhamento,
      promessaSitFin
    ]);
    const dadosBrutos = resultados.flat();
    const dados = agruparInternacionais(dadosBrutos);
    aplicarAcompanhamentoNaLista(dados, listaAcompanhamento);
    aplicarSituacaoFinanceiraPublica(dados, sitFinanceira);

    dados.sort((a, b) => {
      const getPrioridade = (item) => {
        const temVencida = item.parcelas && item.parcelas.some(p => (p.vencida || p.temMulta) && !p.pago);
        if (temVencida) return 1;
        if (item.resumoPago !== "Pago") return 2;
        return 3;
      };
      return getPrioridade(a) - getPrioridade(b);
    });

    cacheDados = dados;
    todosExpandidos = false;

    loading.classList.add("is-leaving");
    await aguardar(180);
    loading.classList.add("hidden");
    loading.classList.remove("is-leaving");

    if (textoUsuario) textoUsuario.textContent = input;
    if (barraVoltar) barraVoltar.classList.remove("hidden");

    if (dados.length === 0) {
      resultadosDiv.innerHTML = `
        <div data-empty-state class="col-span-full ceg-card-enter bg-white p-10 rounded-[28px] text-center border border-soft-border shadow-card" style="--delay: 0ms;">
          <div class="w-14 h-14 rounded-2xl bg-soft-pink-soft border border-soft-pink-border flex items-center justify-center mx-auto mb-3.5 success-pop">
            <svg class="w-7 h-7" viewBox="0 0 28 28" fill="none">
              <rect x="4.5" y="10.5" width="19" height="12.5" rx="3" fill="#FFC4CF" stroke="#7A4E63" stroke-width="1.5"/>
              <path d="M3.5 10.5C3.5 9.1 4.6 8 6 8H22C23.4 8 24.5 9.1 24.5 10.5V11.5H3.5V10.5Z" fill="#FFF2CC" stroke="#7A4E63" stroke-width="1.5"/>
              <circle cx="11.2" cy="16.2" r="1.2" fill="#7A4E63"/>
              <circle cx="16.8" cy="16.2" r="1.2" fill="#7A4E63"/>
              <path d="M12.5 19.6C13.2 18.7 14.8 18.7 15.5 19.6" stroke="#7A4E63" stroke-width="1.4" stroke-linecap="round"/>
            </svg>
          </div>
          <h3 class="font-display text-lg font-semibold text-soft-ink">Nenhuma caixinha encontrada</h3>
          <p class="text-sm text-soft-muted mt-1 max-w-md mx-auto">
            Não localizamos itens para <strong class="text-soft-pink-deep">${input}</strong>. Verifique se o @ foi digitado exatamente como está na planilha.
          </p>
        </div>`;
      return;
    }

    const total = dados.length;
    const quitadas = dados.filter(i => i.resumoPago === "Pago").length;

    let somaTotalPendentesCentavos = 0;
    let temAlgumaMulta = false;
    dados.forEach(item => {
      if (item.parcelas && Array.isArray(item.parcelas)) {
        item.parcelas.forEach(p => {
          if (!p.pago) {
            if (p.temMulta && p.multaCentavos > 0) temAlgumaMulta = true;
            const c = typeof p.valorAtualizadoCentavos === "number"
              ? p.valorAtualizadoCentavos
              : parseValorStringCentavos(p.valor);
            somaTotalPendentesCentavos += c;
          }
        });
      }
    });
    const somaTotalPendentes = somaTotalPendentesCentavos / 100;

    SoundFX.play("loaded");
    painelResumo.classList.remove("hidden");
    atualizarContadoresFiltros();
    animarEntradaPainelResumo();

    const elTotal = document.getElementById("statTotalCegs");
    const elQuit = document.getElementById("statQuitadas");
    const elPend = document.getElementById("statPendentes");

    if (elPend) elPend.classList.toggle("inad-valor-multa", temAlgumaMulta);

    animarNumero(elTotal, 0, total, null, 600, () => acionarPopIndicador(elTotal));
    setTimeout(() => {
      animarNumero(elQuit, 0, quitadas, null, 620, () => acionarPopIndicador(elQuit));
    }, 85);
    setTimeout(() => {
      animarNumero(
        elPend,
        0,
        somaTotalPendentes,
        v => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }),
        700,
        () => acionarPopIndicador(elPend)
      );
    }, 170);

    atualizarBotaoExpandir(false);
    filtrarResultados("todos", true, 220, true);
  } catch (erro) {
    console.error(erro);
    SoundFX.play("error");
    loading.classList.add("is-leaving");
    await aguardar(160);
    loading.classList.add("hidden");
    loading.classList.remove("is-leaving");

    if (barraVoltar) barraVoltar.classList.remove("hidden");
    resultadosDiv.innerHTML = `
      <div data-empty-state class="col-span-full anim-shake bg-white p-8 rounded-[28px] text-center border border-soft-pink-border shadow-card">
        <div class="w-12 h-12 rounded-2xl bg-soft-pink-soft border border-soft-pink-border flex items-center justify-center mx-auto mb-3">
          ${SOFT_ICONS.alert}
        </div>
        <h3 class="font-display text-base font-semibold text-soft-ink">Erro ao conectar com a planilha</h3>
        <p class="text-xs text-soft-muted mt-1 max-w-md mx-auto">Verifique sua conexão ou se publicou uma "Nova versão" em Gerenciar implantações.</p>
      </div>`;
    mostrarToast("Não foi possível conectar com as planilhas.", "erro");
  } finally {
    if (btnBuscar) {
      btnBuscar.disabled = false;
      btnBuscar.innerHTML = `<span>Consultar</span><svg class="w-4 h-4 transition-transform duration-200 group-hover:translate-x-1 shrink-0" viewBox="0 0 20 20" fill="none"><path d="M4.5 10H15.5M15.5 10L11 5.5M15.5 10L11 14.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    }
  }
}

/* ==========================================
   FILTROS & PAGINAÇÃO
   ========================================== */
function filtrarResultados(filtro, imediato = false, atrasoInicialCards = 0, silencioso = false) {
  if (!silencioso) SoundFX.play("filter");

  filtroAtual = filtro;
  paginaAtual = 1;
  todosExpandidos = false;
  atualizarBotaoExpandir(false);

  const estilosFiltro = {
    todos: {
      ativo: "is-active-filter bg-soft-pink text-white border-soft-pink shadow-soft-btn",
      inativo: "bg-soft-bg hover:bg-soft-pink-soft text-soft-muted hover:text-soft-pink-deep border-transparent hover:border-soft-pink-border",
      badgeAtivo: "bg-white/25 text-white",
      badgeInativo: "bg-white text-soft-muted border border-soft-border"
    },
    nacionais: {
      ativo: "is-active-filter bg-soft-blue text-white border-soft-blue shadow-[0_6px_16px_-6px_rgba(107,174,227,0.55)]",
      inativo: "bg-soft-bg hover:bg-soft-blue-soft text-soft-muted hover:text-soft-blue-deep border-transparent hover:border-soft-blue-border",
      badgeAtivo: "bg-white/25 text-white",
      badgeInativo: "bg-white text-soft-muted border border-soft-border"
    },
    inters: {
      ativo: "is-active-filter bg-soft-lilac text-white border-soft-lilac shadow-[0_6px_16px_-6px_rgba(158,122,232,0.55)]",
      inativo: "bg-soft-bg hover:bg-soft-lilac-soft text-soft-muted hover:text-soft-lilac-deep border-transparent hover:border-soft-lilac-border",
      badgeAtivo: "bg-white/25 text-white",
      badgeInativo: "bg-white text-soft-muted border border-soft-border"
    },
    pendentes: {
      ativo: "is-active-filter bg-soft-yellow text-white border-soft-yellow shadow-[0_6px_16px_-6px_rgba(230,167,60,0.5)]",
      inativo: "bg-soft-bg hover:bg-soft-yellow-soft text-soft-muted hover:text-soft-yellow-deep border-transparent hover:border-soft-yellow-border",
      badgeAtivo: "bg-white/25 text-white",
      badgeInativo: "bg-white text-soft-muted border border-soft-border"
    },
    nagom: {
      ativo: "is-active-filter bg-soft-pink-deep text-white border-soft-pink-deep shadow-soft-btn",
      inativo: "bg-soft-bg hover:bg-soft-pink-soft text-soft-muted hover:text-soft-pink-deep border-transparent hover:border-soft-pink-border",
      badgeAtivo: "bg-white/25 text-white",
      badgeInativo: "bg-white text-soft-muted border border-soft-border"
    },
    recebidos: {
      ativo: "is-active-filter bg-soft-mint text-white border-soft-mint shadow-[0_6px_16px_-6px_rgba(66,186,143,0.5)]",
      inativo: "bg-soft-bg hover:bg-soft-mint-soft text-soft-muted hover:text-soft-mint-deep border-transparent hover:border-soft-mint-border",
      badgeAtivo: "bg-white/25 text-white",
      badgeInativo: "bg-white text-soft-muted border border-soft-border"
    }
  };

  Object.keys(estilosFiltro).forEach(chave => {
    const btn = document.getElementById(`btn-${chave}`);
    const badge = document.getElementById(`count-${chave}`);
    if (!btn) return;
    const ativo = chave === filtro;
    const cfg = estilosFiltro[chave];
    const manterAnimEntrada = btn.classList.contains("filter-pill-enter") ? "filter-pill-enter" : "";
    btn.className = `filtro-btn ${manterAnimEntrada} shrink-0 inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-full border cursor-pointer ${ativo ? cfg.ativo : cfg.inativo}`;
    if (badge) {
      badge.className = `text-[10px] font-bold px-1.5 py-0.5 rounded-full tabular-nums transition-colors ${ativo ? cfg.badgeAtivo : cfg.badgeInativo}`;
    }
  });

  let filtrados = cacheDados;
  if (filtro === "nacionais") {
    filtrados = cacheDados.filter(i => i.tipo === "nacional");
  } else if (filtro === "inters") {
    filtrados = cacheDados.filter(i => i.tipo === "inter");
  } else if (filtro === "pendentes") {
    filtrados = cacheDados.filter(i => i.resumoPago !== "Pago");
  } else if (filtro === "nagom") {
    filtrados = cacheDados.filter(i => i.statusEnvio === "solicitar" || i.statusEnvio === "solicitado");
  } else if (filtro === "recebidos") {
    filtrados = cacheDados.filter(i => i.statusEnvio === "recebido");
  }

  listaFiltradaAtual = filtrados;
  alternarBannerNaGom(filtro === "nagom" && filtrados.length > 0);
  transicionarRenderGrade(imediato, false, atrasoInicialCards);
}

function irParaPagina(novaPagina) {
  const totalPaginas = Math.max(1, Math.ceil(listaFiltradaAtual.length / ITENS_POR_PAGINA));
  const destino = Math.min(Math.max(1, novaPagina), totalPaginas);
  if (destino === paginaAtual) return;
  SoundFX.play("filter");
  paginaAtual = destino;
  todosExpandidos = false;
  atualizarBotaoExpandir(false);
  transicionarRenderGrade(false, true, 0);
}

function transicionarRenderGrade(imediato = false, rolarParaTopo = false, atrasoBase = 0) {
  const stage = document.getElementById("resultados");
  if (transicaoGradeTimer) {
    clearTimeout(transicaoGradeTimer);
    transicaoGradeTimer = null;
  }

  const executarEntrada = () => {
    const inicio = (paginaAtual - 1) * ITENS_POR_PAGINA;
    const fim = inicio + ITENS_POR_PAGINA;
    const fatia = listaFiltradaAtual.slice(inicio, fim);

    renderizarCards(fatia, atrasoBase);
    renderizarPaginacao();

    requestAnimationFrame(() => {
      stage.style.minHeight = "";
    });

    if (rolarParaTopo) {
      const painel = document.getElementById("painelResumo");
      if (painel) painel.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const cardsAtuais = stage.querySelectorAll(".ceg-card, [data-empty-state]");
  if (imediato || prefereMovimentoReduzido() || cardsAtuais.length === 0) {
    executarEntrada();
    return;
  }

  const alturaAtual = stage.offsetHeight;
  if (alturaAtual > 0) {
    stage.style.minHeight = `${Math.min(alturaAtual, 420)}px`;
  }

  cardsAtuais.forEach((card, i) => {
    card.style.setProperty("--exit-delay", `${Math.min(i * 18, 90)}ms`);
    card.classList.add("ceg-card-exit");
  });

  transicaoGradeTimer = setTimeout(() => {
    transicaoGradeTimer = null;
    executarEntrada();
  }, 220);
}

function renderizarPaginacao() {
  const container = document.getElementById("paginacaoContainer");
  const info = document.getElementById("paginacaoInfo");
  const controles = document.getElementById("paginacaoControles");
  const topoMobile = document.getElementById("resumoPaginaTopo");

  const total = listaFiltradaAtual.length;
  const totalPaginas = Math.ceil(total / ITENS_POR_PAGINA);

  if (topoMobile) {
    topoMobile.textContent = total > 0 ? `${total} ${total === 1 ? "CEG" : "CEGs"}` : "";
  }

  if (totalPaginas <= 1) {
    container.classList.add("hidden");
    return;
  }

  const inicio = (paginaAtual - 1) * ITENS_POR_PAGINA + 1;
  const fim = Math.min(paginaAtual * ITENS_POR_PAGINA, total);
  info.textContent = `Mostrando ${inicio}–${fim} de ${total} CEGs`;

  let html = `
    <button
      type="button"
      data-ripple
      onclick="irParaPagina(${paginaAtual - 1})"
      ${paginaAtual === 1 ? "disabled" : ""}
      aria-label="Página anterior"
      class="btn-interactive inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold border border-soft-border bg-soft-bg hover:bg-soft-pink-soft hover:text-soft-pink-deep hover:border-soft-pink-border text-soft-ink disabled:opacity-40 disabled:pointer-events-none cursor-pointer">
      <svg class="w-3.5 h-3.5" viewBox="0 0 20 20" fill="none"><path d="M12.5 5.5L8 10L12.5 14.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <span class="hidden sm:inline">Anterior</span>
    </button>
  `;

  const paginas = [];
  for (let p = 1; p <= totalPaginas; p++) {
    if (p === 1 || p === totalPaginas || Math.abs(p - paginaAtual) <= 1) {
      paginas.push(p);
    } else if (paginas[paginas.length - 1] !== "...") {
      paginas.push("...");
    }
  }

  paginas.forEach(p => {
    if (p === "...") {
      html += `<span class="px-1 text-xs font-semibold text-soft-faint select-none">…</span>`;
    } else if (p === paginaAtual) {
      html += `
        <button type="button" aria-current="page" class="w-8 h-8 rounded-full font-display text-sm font-medium bg-soft-pink text-white shadow-soft-btn tabular-nums cursor-default success-pop">
          ${p}
        </button>`;
    } else {
      html += `
        <button type="button" data-ripple onclick="irParaPagina(${p})" class="btn-interactive w-8 h-8 rounded-full font-display text-sm font-medium bg-soft-bg hover:bg-soft-pink-soft text-soft-muted hover:text-soft-pink-deep border border-transparent hover:border-soft-pink-border tabular-nums cursor-pointer">
          ${p}
        </button>`;
    }
  });

  html += `
    <button
      type="button"
      data-ripple
      onclick="irParaPagina(${paginaAtual + 1})"
      ${paginaAtual === totalPaginas ? "disabled" : ""}
      aria-label="Próxima página"
      class="btn-interactive inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold border border-soft-border bg-soft-bg hover:bg-soft-pink-soft hover:text-soft-pink-deep hover:border-soft-pink-border text-soft-ink disabled:opacity-40 disabled:pointer-events-none cursor-pointer">
      <span class="hidden sm:inline">Próxima</span>
      <svg class="w-3.5 h-3.5" viewBox="0 0 20 20" fill="none"><path d="M7.5 5.5L12 10L7.5 14.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
  `;

  controles.innerHTML = html;
  container.classList.remove("hidden");
}

/* ==========================================
   EXPANSÃO DE CARDS
   ========================================== */
function atualizarBotaoExpandir(expandido) {
  const btn = document.getElementById("btnExpandirTodos");
  if (!btn) return;
  btn.innerHTML = expandido
    ? `<svg class="w-3.5 h-3.5" viewBox="0 0 20 20" fill="none"><path d="M6 12L10 8L14 12M6 4L10 8L14 4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Recolher todos</span>`
    : `<svg class="w-3.5 h-3.5" viewBox="0 0 20 20" fill="none"><path d="M6 8L10 4L14 8M6 12L10 16L14 12" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Expandir todos</span>`;
}

function alternarCard(elementoGatilho) {
  const card = elementoGatilho.closest(".ceg-card");
  if (!card) return;
  card.classList.toggle("aberto");
  const aberto = card.classList.contains("aberto");
  SoundFX.play(aberto ? "expand" : "collapse");

  const btn = card.querySelector("[data-card-toggle]");
  if (btn) btn.setAttribute("aria-expanded", aberto ? "true" : "false");
  const label = card.querySelector("[data-toggle-label]");
  if (label) label.textContent = aberto ? "Ocultar" : "Detalhes";
}

function alternarTodosCards() {
  todosExpandidos = !todosExpandidos;
  SoundFX.play(todosExpandidos ? "expand" : "collapse");
  const cards = document.querySelectorAll(".ceg-card");
  cards.forEach((card, idx) => {
    const aplicar = () => {
      if (todosExpandidos) card.classList.add("aberto");
      else card.classList.remove("aberto");
      const btn = card.querySelector("[data-card-toggle]");
      if (btn) btn.setAttribute("aria-expanded", todosExpandidos ? "true" : "false");
      const label = card.querySelector("[data-toggle-label]");
      if (label) label.textContent = todosExpandidos ? "Ocultar" : "Detalhes";
    };
    if (prefereMovimentoReduzido()) aplicar();
    else setTimeout(aplicar, Math.min(idx * 35, 210));
  });
  atualizarBotaoExpandir(todosExpandidos);
}

/* ==========================================
   RENDERIZAÇÃO DOS CARDS DE CEG
   ========================================== */
function montarParcelasGrid(parcelas, offsetIndice = 1) {
  if (!parcelas || parcelas.length === 0) return "";
  let html = `<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">`;

  parcelas.forEach((p, idx) => {
    const temMulta = !p.pago && Boolean(p.temMulta && p.multaCentavos > 0);
    let corSlip = "";
    let seloStatus = "";
    let clickAttr = "";

    if (p.pago) {
      corSlip = "bg-soft-mint-soft/75 border-soft-mint-border text-soft-ink";
      seloStatus = `
        <span class="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-white text-soft-mint-deep border border-soft-mint-border shrink-0">
          ${SOFT_ICONS.check}
          <span>Pago</span>
        </span>`;
    } else if (temMulta || p.vencida) {
      corSlip = "btn-interactive inad-slip-multa text-soft-ink cursor-pointer";
      seloStatus = `
        <span class="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full border inad-badge-multa shrink-0">
          ${SOFT_ICONS.alert}
          <span>${temMulta ? "Multa" : "Vencido"}</span>
        </span>`;
      clickAttr = `data-ripple onclick="event.stopPropagation(); abrirModalPagamento()" title="Prazo vencido! Clique para ver dados de pagamento"`;
    } else {
      corSlip = "btn-interactive bg-soft-yellow-soft/90 border-soft-yellow-border hover:border-soft-yellow text-soft-ink cursor-pointer";
      seloStatus = `
        <span class="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-white text-soft-yellow-deep border border-soft-yellow-border shrink-0">
          ${SOFT_ICONS.clock}
          <span>${p.extensaoAtiva ? "Estendido" : "A pagar"}</span>
        </span>`;
      clickAttr = `data-ripple onclick="event.stopPropagation(); abrirModalPagamento()" title="Clique para ver dados de pagamento"`;
    }

    const tituloLower = String(p.titulo || "").toLowerCase();
    let iconeTopo = SOFT_ICONS.calendar;
    let labelTopo = p.origem === "admin"
      ? (p.tituloCurto || p.categoriaLabel)
      : (p.rotuloCaixa || p.titulo || "Parcela");

    if (!p.rotuloCaixa && p.origem !== "admin") {
      if (p.categoria === "frete_inter" || tituloLower.includes("frete inter")) {
        iconeTopo = SOFT_ICONS.plane;
        labelTopo = "Frete Inter";
      } else if (p.categoria === "frete_nacional" || tituloLower.includes("frete")) {
        iconeTopo = SOFT_ICONS.truck;
        labelTopo = "Frete Nacional";
      } else if (p.categoria === "taxa_rf" || tituloLower.includes("taxa")) {
        iconeTopo = SOFT_ICONS.tax;
        labelTopo = "Taxa da RF";
      } else {
        labelTopo = "Item";
      }
    } else if (p.categoria === "frete_inter" || tituloLower.includes("frete inter")) {
      iconeTopo = SOFT_ICONS.plane;
    } else if (p.categoria === "frete_nacional" || tituloLower.includes("frete")) {
      iconeTopo = SOFT_ICONS.truck;
    } else if (p.categoria === "taxa_rf" || tituloLower.includes("taxa")) {
      iconeTopo = SOFT_ICONS.tax;
    }

    const prazoBruto = p.limiteEfetivoTexto || p.prazoOriginalTexto || p.prazo || p.titulo || "";
    const prazoFormatado = formatarDataDMY(prazoBruto, p.vencimentoIso);
    const linhaPrazoHtml = prazoFormatado
      ? `<span class="text-[11px] font-semibold ${p.extensaoAtiva && !p.pago ? "text-soft-blue-deep" : "text-soft-muted"} block mt-0.5 leading-snug">${p.extensaoAtiva && !p.pago ? "Estendido até" : "Vence"}: ${prazoFormatado}</span>`
      : ``;

    const valorExibir = temMulta
      ? (p.valorAtualizadoFormatado || formatarMoedaCentavosBRL(p.valorAtualizadoCentavos))
      : p.valor;

    const detalheMultaHtml = temMulta
      ? `<span class="text-[10px] font-semibold text-soft-muted block mt-0.5 leading-snug">Original: ${p.valorOriginalFormatado} • Multa: <strong class="inad-valor-multa">${p.multaFormatada}</strong> (${p.diasAtraso} ${p.diasAtraso === 1 ? "dia" : "dias"})</span>`
      : ``;

    const sIdx = Math.min(offsetIndice + idx, 7);
    html += `
      <div ${clickAttr} class="expand-stagger border rounded-2xl px-3 py-2.5 flex items-center justify-between gap-2 ${corSlip}" style="--stagger-i: ${sIdx};">
        <div class="min-w-0">
          <span class="inline-flex items-center gap-1.5 text-[11px] font-semibold text-soft-muted max-w-full">
            ${iconeTopo}
            <span class="truncate">${labelTopo}</span>
          </span>
          <span class="font-display font-medium text-[15px] tabular-nums block mt-0.5 ${temMulta ? "inad-valor-multa font-semibold" : "text-soft-ink"}">${valorExibir}</span>
          ${linhaPrazoHtml}
          ${detalheMultaHtml}
        </div>
        ${seloStatus}
      </div>
    `;
  });

  html += `</div>`;
  return html;
}

function renderizarCards(lista, atrasoBase = 0) {
  const resultadosDiv = document.getElementById("resultados");
  resultadosDiv.innerHTML = "";

  if (lista.length === 0) {
    resultadosDiv.innerHTML = `
      <div data-empty-state class="col-span-full ceg-card-enter bg-white p-10 rounded-[28px] text-center border border-soft-border shadow-card" style="--delay: 0ms;">
        <div class="w-14 h-14 rounded-2xl bg-soft-lilac-soft border border-soft-lilac-border flex items-center justify-center mx-auto mb-3 success-pop">
          ${SOFT_ICONS.star}
        </div>
        <p class="font-display font-semibold text-soft-ink text-base">Nenhuma CEG neste filtro</p>
        <p class="text-xs text-soft-muted mt-1">Experimente selecionar outra categoria acima.</p>
      </div>`;
    return;
  }

  const podeExibirBotaoRepassar =
    (contextoRenderClaims === "perfil" ||
      (!document.body.classList.contains("admin-mode") && typeof PerfilUsuario !== "undefined" && PerfilUsuario.isAberto())) &&
    typeof BigHugAuth !== "undefined" &&
    BigHugAuth.isLogado() &&
    typeof PerfilUsuario !== "undefined";

  lista.forEach((item, index) => {
    const isTudoPago = item.resumoPago === "Pago";
    const temVencida = item.parcelas && item.parcelas.some(p => (p.vencida || p.temMulta) && !p.pago);
    const resumoQtd = calcularResumoQtdItens(item);
    const ehInter = item.tipo === "inter";

    const badgeTipo = ehInter
      ? `<span class="inline-flex items-center gap-1 text-[11px] font-bold text-soft-lilac-deep bg-soft-lilac-soft border border-soft-lilac-border px-2.5 py-0.5 rounded-full">
           <span class="card-icon-react inline-flex">${SOFT_ICONS.plane}</span>
           <span>Inter</span>
         </span>`
      : `<span class="inline-flex items-center gap-1 text-[11px] font-bold text-soft-blue-deep bg-soft-blue-soft border border-soft-blue-border px-2.5 py-0.5 rounded-full">
           <span class="card-icon-react inline-flex">${SOFT_ICONS.house}</span>
           <span>Nacional</span>
         </span>`;

    let badgeFinanceiro = "";
    let corBolinhaStatus = "";
    if (isTudoPago) {
      corBolinhaStatus = "bg-soft-mint";
      badgeFinanceiro = `
        <span class="inline-flex items-center gap-1 text-[11px] font-bold text-soft-mint-deep bg-soft-mint-soft border border-soft-mint-border px-2.5 py-0.5 rounded-full">
          ${SOFT_ICONS.check}
          <span>Tudo Pago</span>
        </span>`;
    } else if (temVencida) {
      corBolinhaStatus = "bg-[#ce1614]";
      badgeFinanceiro = `
        <span class="inline-flex items-center gap-1 text-[11px] font-bold inad-badge-multa border px-2.5 py-0.5 rounded-full">
          ${SOFT_ICONS.alert}
          <span>Multa</span>
        </span>`;
    } else {
      corBolinhaStatus = "bg-soft-yellow";
      badgeFinanceiro = `
        <span class="inline-flex items-center gap-1 text-[11px] font-bold text-soft-yellow-deep bg-soft-yellow-soft border border-soft-yellow-border px-2.5 py-0.5 rounded-full">
          ${SOFT_ICONS.clock}
          <span>A Pagar</span>
        </span>`;
    }

    let miniBadgeEnvio = "";
    if (item.statusEnvio === "recebido") {
      miniBadgeEnvio = `
        <span class="inline-flex items-center gap-1 text-[11px] font-bold text-soft-mint-deep bg-soft-mint-soft border border-soft-mint-border px-2.5 py-0.5 rounded-full">
          ${SOFT_ICONS.truck}
          <span>Enviado</span>
        </span>`;
    } else if (item.statusEnvio === "solicitado") {
      miniBadgeEnvio = `
        <span class="inline-flex items-center gap-1 text-[11px] font-bold text-soft-yellow-deep bg-soft-yellow-soft border border-soft-yellow-border px-2.5 py-0.5 rounded-full">
          ${SOFT_ICONS.letter}
          <span>Envio Solicitado</span>
        </span>`;
    } else if (item.statusEnvio === "solicitar") {
      miniBadgeEnvio = `
        <span class="inline-flex items-center gap-1 text-[11px] font-bold text-soft-pink-deep bg-soft-pink-soft border border-soft-pink-border px-2.5 py-0.5 rounded-full">
          ${SOFT_ICONS.bell}
          <span>Solicitar Envio</span>
        </span>`;
    }

    const blocoAcompanhamentoCard = (!ehInter || !item.subItens || item.subItens.length <= 1)
      ? renderizarBlocoAcompanhamentoEnvio(item.acompanhamentoEnvio, false)
      : "";

    let temBannerEnvio = false;
    let bannerEnvioHTML = "";
    if (!blocoAcompanhamentoCard && item.statusEnvio === "recebido") {
      temBannerEnvio = true;
      bannerEnvioHTML = `
        <div class="expand-stagger mb-3 bg-soft-mint-soft/80 border border-soft-mint-border text-soft-mint-deep px-3.5 py-2.5 rounded-2xl text-[11px] font-semibold flex items-start gap-2" style="--stagger-i: 1;">
          <span class="mt-0.5">${SOFT_ICONS.truck}</span>
          <span><strong class="font-bold">Itens enviados!</strong> Confira o código de rastreio na planilha da GOM.</span>
        </div>`;
    } else if (!blocoAcompanhamentoCard && item.statusEnvio === "solicitado") {
      temBannerEnvio = true;
      bannerEnvioHTML = `
        <div class="expand-stagger mb-3 bg-soft-yellow-soft/85 border border-soft-yellow-border text-soft-yellow-deep px-3.5 py-2.5 rounded-2xl text-[11px] font-semibold flex items-start gap-2" style="--stagger-i: 1;">
          <span class="mt-0.5">${SOFT_ICONS.letter}</span>
          <span><strong class="font-bold">Envio já solicitado!</strong> Sua solicitação foi encaminhada para a GOM.</span>
        </div>`;
    } else if (item.statusEnvio === "solicitar") {
      temBannerEnvio = true;
      const limiteTexto = item.prazoEnvio ? `até <strong class="font-bold">${item.prazoEnvio}</strong>` : `até a data limite`;
      const chegadaTexto = item.dataChegada ? ` (chegou em ${item.dataChegada})` : "";
      bannerEnvioHTML = `
        <div class="expand-stagger mb-3 bg-soft-pink-soft/85 border border-soft-pink-border text-soft-pink-deep px-3.5 py-2.5 rounded-2xl text-[11px] font-semibold flex items-start gap-2" style="--stagger-i: 1;">
          <span class="mt-0.5">${SOFT_ICONS.bell}</span>
          <span><strong class="font-bold">Chegou na GOM${chegadaTexto}!</strong> Solicitar envio ${limiteTexto}.</span>
        </div>`;
    }

    const offsetParcelas = temBannerEnvio ? 2 : 1;

    let conteudoInternoHTML = "";
    if (ehInter && item.subItens && item.subItens.length > 0) {
      conteudoInternoHTML = `<div class="space-y-2.5">`;
      item.subItens.forEach((sub, idx) => {
        const subIdx = Math.min(offsetParcelas + idx, 6);
        const blocoSubAcomp = item.subItens.length > 1
          ? renderizarBlocoAcompanhamentoEnvio(sub.acompanhamentoEnvio, true)
          : "";
        conteudoInternoHTML += `
          <div class="expand-stagger bg-white border border-soft-border rounded-2xl p-3" style="--stagger-i: ${subIdx};">
            <div class="flex items-center gap-2 mb-2.5">
              <span class="w-5 h-5 rounded-full bg-soft-lilac-soft border border-soft-lilac-border text-soft-lilac-deep font-display text-[11px] font-medium inline-flex items-center justify-center shrink-0">${idx + 1}</span>
              ${SOFT_ICONS.tag}
              <span class="text-xs font-bold text-soft-ink truncate">${sub.nomeItem}</span>
            </div>
            ${blocoSubAcomp}
            ${montarParcelasGrid(sub.parcelas, subIdx)}
          </div>
        `;
      });
      if (item.cobrancasAdmin && item.cobrancasAdmin.length > 0) {
        conteudoInternoHTML += `
          <div class="expand-stagger bg-white border border-soft-border rounded-2xl p-3" style="--stagger-i: 6;">
            <p class="text-[11px] font-bold text-soft-lilac-deep mb-2">Cobranças adicionais desta CEG</p>
            ${montarParcelasGrid(item.cobrancasAdmin, 6)}
          </div>`;
      }
      conteudoInternoHTML += `</div>`;
    } else {
      conteudoInternoHTML = montarParcelasGrid(item.parcelas, offsetParcelas);
    }

    const cegNomeEscapado = String(item.ceg || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const userEscapado = String(item.user || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const atraso = atrasoBase + Math.min(index * 60, 420);
    const classeAberto = todosExpandidos ? "aberto" : "";

    resultadosDiv.innerHTML += `
      <article class="ceg-card ceg-card-enter ${classeAberto} bg-white rounded-3xl border border-soft-border shadow-card flex flex-col overflow-hidden" style="--delay: ${atraso}ms;">
        <div
          data-card-toggle
          role="button"
          tabindex="0"
          aria-expanded="${todosExpandidos ? "true" : "false"}"
          onclick="alternarCard(this)"
          onkeypress="if(event.key === 'Enter' || event.key === ' ') { event.preventDefault(); alternarCard(this); }"
          class="p-5 cursor-pointer select-none flex flex-col gap-3">

          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-1.5 flex-wrap">
              ${badgeTipo}
              ${miniBadgeEnvio}
            </div>
            ${badgeFinanceiro}
          </div>

          <div class="min-w-0">
            <h3 class="font-display text-lg font-semibold text-soft-ink leading-snug line-clamp-2" title="${item.ceg}">
              ${item.ceg}
            </h3>

            <div class="mt-2.5 flex items-center gap-2 text-xs text-soft-muted bg-soft-bg border border-soft-divider rounded-2xl px-3.5 py-2.5">
              <span class="inline-flex items-center gap-1 font-bold text-soft-pink-deep shrink-0">
                <span class="card-icon-react inline-flex">${SOFT_ICONS.tag}</span>
                <span>${resumoQtd.qtdTexto}</span>
              </span>
              <span class="text-soft-border">•</span>
              <span class="truncate text-soft-ink font-semibold" title="${resumoQtd.descricao}">${resumoQtd.descricao}</span>
            </div>

            ${blocoAcompanhamentoCard}
          </div>

          <div class="pt-3 border-t border-soft-divider flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <span class="w-2 h-2 rounded-full ${corBolinhaStatus} shrink-0"></span>
              <span class="text-xs font-semibold text-soft-muted truncate" title="Status: ${item.statusCeg}">
                ${item.statusCeg || "Em andamento"}
              </span>
            </div>

            <span class="details-pill-btn inline-flex items-center gap-1 text-[11px] font-bold text-soft-pink-deep bg-soft-pink-soft border border-soft-pink-border px-3 py-1 rounded-full shrink-0 transition-colors duration-200">
              <span data-toggle-label>${todosExpandidos ? "Ocultar" : "Detalhes"}</span>
              <span class="seta-indicador inline-flex">${SOFT_ICONS.chevron}</span>
            </span>
          </div>
        </div>

        <div class="detalhes-wrapper">
          <div class="detalhes-inner">
            <div class="px-5 pb-5 pt-3.5 border-t border-soft-divider bg-soft-blush/55">
              <div class="expand-stagger flex items-center justify-between gap-2 mb-3" style="--stagger-i: 0;">
                <span class="inline-flex items-center gap-1.5 text-xs text-soft-muted bg-white border border-soft-border px-2.5 py-1 rounded-full min-w-0 truncate">
                  ${SOFT_ICONS.user}
                  <strong class="text-soft-ink font-semibold truncate">${item.user}</strong>
                </span>

                <div class="flex items-center gap-1.5 shrink-0">
                  ${podeExibirBotaoRepassar ? `
                  <button
                    type="button"
                    data-ripple
                    onclick="event.stopPropagation(); PerfilUsuario.abrirModalRepasseCeg('${cegNomeEscapado}', '${item.tipo}', '${String(item.item || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/"/g, "&quot;").replace(/\n/g, " ")}')"
                    class="btn-interactive inline-flex items-center gap-1 bg-white hover:bg-soft-lilac-soft text-soft-lilac-deep font-bold text-[11px] px-3 py-1.5 rounded-full border border-soft-lilac-border cursor-pointer shrink-0">
                    <span>Repassar</span>
                  </button>` : ""}
                  <button
                    type="button"
                    data-ripple
                    onclick="event.stopPropagation(); abrirModalFoto('${cegNomeEscapado}', '${item.tipo}', '${userEscapado}')"
                    class="btn-interactive group inline-flex items-center gap-1.5 bg-white hover:bg-soft-pink-soft text-soft-pink-deep font-bold text-[11px] px-3 py-1.5 rounded-full border border-soft-pink-border cursor-pointer shrink-0">
                    <span class="icon-nudge inline-flex">${SOFT_ICONS.camera}</span>
                    <span>Ver Fotos</span>
                  </button>
                </div>
              </div>

              ${bannerEnvioHTML}
              ${conteudoInternoHTML}
            </div>
          </div>
        </div>
      </article>
    `;
  });
}

/* ==========================================
   MODAL DE PAGAMENTO & UPLOAD DE COMPROVANTE
   ========================================== */
function atualizarNomeArquivoComprovante(input) {
  const labelNome = document.getElementById("nomeArquivoSelecionado");
  const previewWrap = document.getElementById("previewComprovanteWrap");
  const previewImg = document.getElementById("previewComprovanteImg");

  previewComprovanteDataUrl = null;
  if (previewWrap) previewWrap.classList.add("hidden");

  if (!labelNome) return;
  if (input && input.files && input.files.length > 0) {
    SoundFX.play("click");
    const arquivo = input.files[0];
    labelNome.textContent = arquivo.name;
    labelNome.className = "text-xs text-soft-lilac-deep font-bold truncate max-w-full text-center sm:text-left success-pop";

    if (arquivo.type && arquivo.type.startsWith("image/") && previewWrap && previewImg) {
      const reader = new FileReader();
      reader.onload = (e) => {
        previewComprovanteDataUrl = e.target.result;
        previewImg.src = previewComprovanteDataUrl;
        previewWrap.classList.remove("hidden");
      };
      reader.readAsDataURL(arquivo);
    }
  } else {
    labelNome.textContent = "Nenhum arquivo selecionado";
    labelNome.className = "text-xs text-soft-muted font-semibold truncate max-w-full text-center sm:text-left";
  }
}

function abrirComprovanteNoLightbox(imgEl) {
  if (!previewComprovanteDataUrl) return;
  const nome = document.getElementById("nomeArquivoSelecionado")?.textContent || "Comprovante";
  abrirLightbox([{ url: previewComprovanteDataUrl, nome }], 0, imgEl);
}

function alternarSelecaoTodosPagamentos() {
  SoundFX.play("filter");
  const todos = document.querySelectorAll(".checkbox-pagamento");
  if (todos.length === 0) return;
  const todosMarcados = Array.from(todos).every(cb => cb.checked);
  todos.forEach(cb => { cb.checked = !todosMarcados; });
  atualizarSomaCarrinho(true);
}

function abrirModalPagamento() {
  const containerLista = document.getElementById("listaSeletorPagamento");
  const statusDiv = document.getElementById("statusEnvioComprovante");
  const inputArq = document.getElementById("inputArquivoComprovante");
  const btnSelTodos = document.getElementById("btnSelecionarTodosPag");

  ultimoTotalCarrinho = 0;
  containerLista.innerHTML = "";
  statusDiv.classList.add("hidden");
  if (inputArq) {
    inputArq.value = "";
    atualizarNomeArquivoComprovante(inputArq);
  }

  let htmlItens = "";
  let contadorPendentes = 0;

  cacheDados.forEach(item => {
    if (item.parcelas && Array.isArray(item.parcelas)) {
      item.parcelas.forEach(p => {
        if (!p.pago && (p.valor || p.valorAtualizadoCentavos > 0)) {
          contadorPendentes++;
          const temMulta = Boolean(p.temMulta && p.multaCentavos > 0);
          const centavosFinal = typeof p.valorAtualizadoCentavos === "number"
            ? p.valorAtualizadoCentavos
            : parseValorStringCentavos(p.valor);
          const valorNum = centavosFinal / 100;
          const valorTexto = temMulta
            ? (p.valorAtualizadoFormatado || formatarMoedaCentavosBRL(centavosFinal))
            : (p.valor || formatarMoedaCentavosBRL(centavosFinal));

          const rotuloExib = p.rotuloCaixa || p.titulo;
          const ehSoData = /^\s*\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s*$/.test(String(rotuloExib || ""));
          const nomeExibicao = ehSoData ? `${item.ceg}` : `${item.ceg} (${rotuloExib})`;
          const nomeArquivoItem = `${item.ceg} (${p.titulo || rotuloExib})`;
          const nomeSeguro = nomeArquivoItem.replace(/"/g, '&quot;');
          const tagVencida = (temMulta || p.vencida)
            ? `<span class="text-[10px] font-bold inad-badge-multa border px-2 py-0.5 rounded-full shrink-0">Multa</span>`
            : ``;

          const prazoBruto = p.limiteEfetivoTexto || p.prazoOriginalTexto || p.prazo || p.titulo || "";
          const prazoFormatado = formatarDataDMY(prazoBruto, p.vencimentoIso);
          const subPrazo = prazoFormatado
            ? `<span class="block text-xs font-semibold ${p.extensaoAtiva ? "text-soft-blue-deep" : "text-soft-muted"} mt-0.5">${p.extensaoAtiva ? "Estendido até" : "Vence"}: ${prazoFormatado}</span>`
            : ``;
          const subMulta = temMulta
            ? `<span class="block text-[11px] text-soft-muted mt-0.5">Original: ${p.valorOriginalFormatado} + Multa: <strong class="inad-valor-multa">${p.multaFormatada}</strong> (${p.diasAtraso}d)</span>`
            : ``;

          htmlItens += `
            <label class="flex items-center justify-between gap-2.5 bg-soft-bg/80 hover:bg-soft-pink-soft/65 px-3 py-2.5 rounded-xl border border-soft-divider hover:border-soft-pink-border transition-all cursor-pointer">
              <div class="flex items-start gap-2.5 min-w-0">
                <input type="checkbox" value="${valorNum}" data-centavos="${centavosFinal}" data-nome="${nomeSeguro}" onchange="reagirCheckboxPagamento(this)" class="checkbox-pagamento mt-0.5 w-4 h-4 accent-[#F27BA0] rounded cursor-pointer shrink-0">
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <span class="text-xs font-semibold text-soft-ink truncate">${nomeExibicao}</span>
                    ${tagVencida}
                  </div>
                  ${subPrazo}
                  ${subMulta}
                </div>
              </div>
              <span class="font-display text-sm font-semibold tabular-nums shrink-0 ${temMulta ? "inad-valor-multa" : "text-soft-pink-deep"}">${valorTexto}</span>
            </label>
          `;
        }
      });
    }
  });

  if (contadorPendentes === 0) {
    containerLista.innerHTML = `
      <div class="text-center py-6">
        <div class="w-11 h-11 rounded-2xl bg-soft-mint-soft border border-soft-mint-border flex items-center justify-center mx-auto mb-2">
          ${SOFT_ICONS.check}
        </div>
        <p class="text-xs font-semibold text-soft-muted">Nenhum item pendente! Tudo certinho por aqui.</p>
      </div>`;
    if (btnSelTodos) btnSelTodos.classList.add("hidden");
  } else {
    containerLista.innerHTML = htmlItens;
    if (btnSelTodos) btnSelTodos.classList.remove("hidden");
  }

  atualizarSomaCarrinho(false);
  abrirModalSuave("modalPagamento");
}

function reagirCheckboxPagamento(cb) {
  SoundFX.play("click");
  if (!prefereMovimentoReduzido()) {
    cb.classList.remove("checkbox-pop");
    void cb.offsetWidth;
    cb.classList.add("checkbox-pop");
  }
  atualizarSomaCarrinho(true);
}

function atualizarSomaCarrinho(animar = true) {
  const todos = document.querySelectorAll(".checkbox-pagamento");
  const checkboxes = document.querySelectorAll(".checkbox-pagamento:checked");
  let somaCentavos = 0;
  checkboxes.forEach(cb => {
    const cAttr = parseInt(cb.getAttribute("data-centavos"), 10);
    if (!isNaN(cAttr)) {
      somaCentavos += cAttr;
    } else {
      somaCentavos += Math.round((parseFloat(cb.value) || 0) * 100);
    }
  });
  const soma = somaCentavos / 100;

  const valorEl = document.getElementById("valorTotalSelecionado");
  const boxTotal = document.getElementById("boxTotalSelecionado");
  const formatarMoeda = v => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  if (valorEl) {
    if (animar && !prefereMovimentoReduzido()) {
      animarNumero(valorEl, ultimoTotalCarrinho, soma, formatarMoeda, 280);
      valorEl.classList.remove("value-pop");
      void valorEl.offsetWidth;
      valorEl.classList.add("value-pop");

      if (boxTotal) {
        boxTotal.classList.remove("total-glow");
        void boxTotal.offsetWidth;
        boxTotal.classList.add("total-glow");
      }
    } else {
      valorEl.textContent = formatarMoeda(soma);
    }
  }
  ultimoTotalCarrinho = soma;

  const qtdLabel = document.getElementById("qtdSelecionadaLabel");
  if (qtdLabel) {
    const n = checkboxes.length;
    qtdLabel.textContent = n === 0
      ? "Nenhum item selecionado"
      : `${n} ${n === 1 ? "parcela selecionada" : "parcelas selecionadas"}`;
  }

  const btnSelTodos = document.getElementById("btnSelecionarTodosPag");
  if (btnSelTodos && todos.length > 0) {
    btnSelTodos.textContent = (checkboxes.length === todos.length) ? "Limpar seleção" : "Selecionar todos";
  }
}

async function enviarComprovanteDrive(evt) {
  const checkboxes = document.querySelectorAll(".checkbox-pagamento:checked");
  const fileInput = document.getElementById("inputArquivoComprovante");
  const statusDiv = document.getElementById("statusEnvioComprovante");
  const btn = document.getElementById("btnEnviarComprovante");

  if (checkboxes.length === 0) {
    SoundFX.play("error");
    acionarShake(document.getElementById("listaSeletorPagamento"));
    mostrarToast("Selecione na lista acima quais CEGs/itens você está pagando.", "aviso");
    return;
  }

  if (!fileInput.files || fileInput.files.length === 0) {
    SoundFX.play("error");
    acionarShake(document.getElementById("areaUploadComprovante"));
    mostrarToast("Anexe o arquivo (JPG, PNG ou PDF) do comprovante.", "aviso");
    return;
  }

  SoundFX.play("click");

  const arquivo = fileInput.files[0];
  const userDigitado = document.getElementById("userInput")?.value?.trim()
    || (typeof BigHugAuth !== "undefined" && BigHugAuth.getConta()?.handleOficial ? `@${BigHugAuth.getConta().handleOficial}` : "");
  const joinerNome = (cacheDados.length > 0 && cacheDados[0].user) ? cacheDados[0].user : userDigitado;
  const valorTotalTexto = document.getElementById("valorTotalSelecionado").textContent;

  const cegsSelecionadas = [];
  checkboxes.forEach(cb => {
    cegsSelecionadas.push(cb.getAttribute("data-nome"));
  });

  const ext = arquivo.name.split('.').pop() || 'png';
  const nomeLimpoCegs = cegsSelecionadas.join(", ").replace(/[\/\\?%*:|"<>]/g, "-");
  const nomeFinalArquivo = `${joinerNome} - ${valorTotalTexto} - [${nomeLimpoCegs}].${ext}`;

  btn.disabled = true;
  btn.innerHTML = `<svg class="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2.6" stroke-opacity="0.3"/><path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg><span>Enviando...</span>`;
  statusDiv.className = "mt-3 text-xs font-bold text-center py-2.5 px-3.5 rounded-xl bg-soft-yellow-soft text-soft-yellow-deep border border-soft-yellow-border flex items-center justify-center gap-2 success-pop";
  statusDiv.innerHTML = `
    <span>Enviando comprovante</span>
    <span class="inline-flex items-center gap-1">
      <span class="loader-dot w-1.5 h-1.5 rounded-full bg-soft-yellow" style="animation-delay: 0ms;"></span>
      <span class="loader-dot w-1.5 h-1.5 rounded-full bg-soft-pink" style="animation-delay: 150ms;"></span>
      <span class="loader-dot w-1.5 h-1.5 rounded-full bg-soft-lilac" style="animation-delay: 300ms;"></span>
    </span>
  `;

  const reader = new FileReader();
  reader.onload = async function(e) {
    const base64String = e.target.result.split(',')[1];
    try {
      const resposta = await fetch(API_URL_INTER, {
        method: "POST",
        headers: {
          "Content-Type": "text/plain;charset=utf-8"
        },
        body: JSON.stringify({
          action: "uploadComprovante",
          fileName: nomeFinalArquivo,
          mimeType: arquivo.type || "application/octet-stream",
          base64: base64String
        })
      });

      const textoRes = await resposta.text();
      let resJson;
      try {
        resJson = JSON.parse(textoRes);
      } catch (errParse) {
        throw new Error("Resposta inválida do servidor: " + textoRes);
      }

      if (resJson.sucesso) {
        SoundFX.play("success");
        statusDiv.className = "mt-3 text-xs font-bold text-center py-3 px-4 rounded-xl bg-soft-mint-soft text-soft-mint-deep border border-soft-mint-border flex items-center justify-center gap-2.5 success-pop";
        statusDiv.innerHTML = `
          <svg class="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <circle class="circle-path" cx="12" cy="12" r="9.5" fill="#CAF2E0" stroke="#21825F" stroke-width="1.8"></circle>
            <path class="check-path" d="M8 12.4l2.5 2.5L16 9.5" stroke="#21825F"></path>
          </svg>
          <span>Comprovante enviado com sucesso!</span>
        `;
        fileInput.value = "";
        atualizarNomeArquivoComprovante(fileInput);
        mostrarToast("Comprovante enviado com sucesso!", "sucesso");
        const rect = btn.getBoundingClientRect();
        soltarCelebracao(rect.left + rect.width / 2, rect.top, "sucesso");
      } else {
        throw new Error(resJson.erro || "Erro desconhecido no servidor");
      }
    } catch (err) {
      console.error(err);
      SoundFX.play("error");
      statusDiv.className = "mt-3 text-xs font-bold text-center py-2.5 px-3.5 rounded-xl bg-soft-pink-soft text-soft-pink-deep border border-soft-pink-border flex items-center justify-center gap-2 anim-shake";
      statusDiv.innerHTML = `${SOFT_ICONS.alert}<span>Erro ao enviar: ${err.message}</span>`;
      mostrarToast("Não foi possível enviar o comprovante.", "erro");
    } finally {
      btn.disabled = false;
      btn.innerHTML = `<svg class="w-4 h-4 icon-nudge shrink-0" viewBox="0 0 20 20" fill="none"><path d="M10 2.5L11.9 7.6L17.3 8.2L13.1 11.8L14.3 17.2L10 14.4L5.7 17.2L6.9 11.8L2.7 8.2L8.1 7.6L10 2.5Z" fill="#FFF2CC" stroke="#7A4E63" stroke-width="1.3" stroke-linejoin="round"/></svg><span>Confirmar Pagamento</span>`;
    }
  };
  reader.readAsDataURL(arquivo);
}

function fecharModalPagamento() {
  fecharModalSuave("modalPagamento");
}

function abrirModalEnvio() {
  abrirModalSuave("modalEnvio");
}

function fecharModalEnvio() {
  fecharModalSuave("modalEnvio");
}

function abrirModalRegras() {
  SoundFX.play("click");
  abrirModalSuave("modalRegras");
}

function fecharModalRegras() {
  fecharModalSuave("modalRegras");
}

/* ==========================================
   CARREGAMENTO PÚBLICO: EQUIPE & FEEDBACKS
   ========================================== */
async function carregarEquipePublica() {
  const container = document.getElementById("listaEquipePublica");
  if (!container) return;
  container.innerHTML = `<div class="col-span-full p-8 text-center text-xs font-semibold text-soft-muted">Carregando equipe...</div>`;
  try {
    const res = await fetch(`${API_URL_INTER}?action=equipe&t=${Date.now()}`);
    const equipe = await res.json();
    if (!Array.isArray(equipe) || equipe.length === 0) {
      container.innerHTML = `<div class="col-span-full bg-white rounded-3xl border border-soft-border p-8 text-center text-xs font-semibold text-soft-muted">Nossa equipe está sendo atualizada no painel administrativo!</div>`;
      return;
    }
    container.innerHTML = equipe.map((m, idx) => {
      const linkSalvo = String(m.twitterUrl || "").trim();
      const descLimpa = String(m.descricao || "").trim();
      const handleDaDesc = /^@[A-Za-z0-9_]+$/.test(descLimpa) ? descLimpa.slice(1) : "";

      let urlPerfil = "";
      if (linkSalvo) {
        urlPerfil = /^https?:\/\//i.test(linkSalvo)
          ? linkSalvo
          : `https://x.com/${linkSalvo.replace(/^@/, "")}`;
      } else if (handleDaDesc) {
        urlPerfil = `https://x.com/${handleDaDesc}`;
      }

      const temLink = Boolean(urlPerfil);
      const tagAbertura = temLink
        ? `<a href="${urlPerfil}" target="_blank" rel="noopener noreferrer" onclick="SoundFX.play('click')" aria-label="Abrir perfil de ${m.nome} no X" class="team-card team-card-clickable ceg-card-enter group bg-white rounded-3xl border border-soft-border p-6 text-center flex flex-col items-center cursor-pointer" style="--delay: ${Math.min(idx * 70, 350)}ms;">`
        : `<div class="team-card ceg-card-enter bg-white rounded-3xl border border-soft-border p-6 text-center flex flex-col items-center" style="--delay: ${Math.min(idx * 70, 350)}ms;">`;
      const tagFechamento = temLink ? `</a>` : `</div>`;

      return `
        ${tagAbertura}
          ${m.fotoUrl
            ? `<img src="${m.fotoUrl}" alt="${m.nome}" class="team-avatar w-24 h-24 rounded-full object-cover border-2 border-soft-pink-border mb-3.5 shadow-card">`
            : `<div class="team-avatar w-24 h-24 rounded-full bg-soft-pink-soft border-2 border-soft-pink-border flex items-center justify-center mb-3.5">${SOFT_ICONS.user}</div>`}
          <h3 class="font-display text-base font-semibold text-soft-ink group-hover:text-soft-pink-deep transition-colors">${m.nome}</h3>
          ${m.funcao ? `<span class="text-[11px] font-bold text-soft-pink-deep bg-soft-pink-soft border border-soft-pink-border px-3 py-0.5 rounded-full mt-1.5">${m.funcao}</span>` : ``}
          ${m.descricao ? `<p class="text-xs text-soft-muted group-hover:text-soft-pink-deep transition-colors mt-3 leading-relaxed">${m.descricao}</p>` : ``}
        ${tagFechamento}`;
    }).join("");
  } catch (e) {
    container.innerHTML = `<div class="col-span-full p-8 text-center text-xs font-bold text-soft-pink-deep">Não foi possível carregar a equipe agora.</div>`;
  }
}

async function carregarFeedbacksPublicos() {
  const container = document.getElementById("listaFeedbacksPublicos");
  if (!container) return;
  container.innerHTML = `<div class="col-span-full p-8 text-center text-xs font-semibold text-soft-muted">Carregando feedbacks...</div>`;
  try {
    const res = await fetch(`${API_URL_INTER}?action=feedbacks&t=${Date.now()}`);
    const lista = await res.json();
    if (!Array.isArray(lista) || lista.length === 0) {
      container.innerHTML = `<div class="col-span-full bg-white rounded-3xl border border-soft-border p-8 text-center text-xs font-semibold text-soft-muted">Nenhum feedback publicado ainda.</div>`;
      return;
    }
    feedbacksPublicosCache = lista.map(f => ({ url: f.url, nome: f.autor || f.legenda || "Feedback BigHug" }));
    container.innerHTML = lista.map((fb, idx) => `
      <div class="foto-card group bg-white p-3.5 rounded-3xl border border-soft-border shadow-card flex flex-col gap-2.5" style="--delay: ${Math.min(idx * 65, 360)}ms;">
        <button type="button" onclick="abrirLightbox(feedbacksPublicosCache, ${idx}, this.querySelector('img'))" class="relative w-full overflow-hidden rounded-2xl bg-soft-bg cursor-zoom-in block">
          <img src="${fb.url}" alt="${fb.autor || 'Feedback'}" class="w-full h-64 object-cover rounded-2xl" loading="lazy">
        </button>
        ${(fb.autor || fb.legenda) ? `
          <div class="px-1 text-left">
            ${fb.autor ? `<p class="text-xs font-bold text-soft-pink-deep">${fb.autor}</p>` : ``}
            ${fb.legenda ? `<p class="text-xs text-soft-muted mt-0.5 leading-relaxed">${fb.legenda}</p>` : ``}
          </div>` : ``}
      </div>`).join("");
  } catch (e) {
    container.innerHTML = `<div class="col-span-full p-8 text-center text-xs font-bold text-soft-pink-deep">Não foi possível carregar os feedbacks agora.</div>`;
  }
}

/* ==========================================
   ETAPA 4: RENDERIZAÇÃO DE CLAIMS AUTENTICADAS (PERFIL & ADMIN)
- Reaproveita 100% da lógica de agrupamento, multas, extensões, envios, filtros e modal de pagamento
   ========================================== */
function aplicarPacoteClaimsAutenticado(pacote, opcoes = {}) {
  if (opcoes && opcoes.modoPerfil) {
    definirContextoRenderClaims("perfil");
    document.body.classList.remove("admin-mode");
  } else if (opcoes && opcoes.modoAdmin) {
    definirContextoRenderClaims("admin");
  } else {
    definirContextoRenderClaims("publico");
  }

  const nacionais = Array.isArray(pacote && pacote.nacionais)
    ? pacote.nacionais.map(item => ({ ...item, tipo: "nacional" }))
    : [];
  const internacionais = Array.isArray(pacote && pacote.internacionais)
    ? pacote.internacionais.map(item => ({ ...item, tipo: "inter" }))
    : [];
  const listaAcompanhamento = Array.isArray(pacote && pacote.acompanhamentoEnvios)
    ? pacote.acompanhamentoEnvios
    : [];
  const sitFinanceira = (pacote && pacote.situacaoFinanceira) ? pacote.situacaoFinanceira : null;

  const dadosBrutos = [...nacionais, ...internacionais];
  const dados = agruparInternacionais(dadosBrutos);
  aplicarAcompanhamentoNaLista(dados, listaAcompanhamento);
  aplicarSituacaoFinanceiraPublica(dados, sitFinanceira);

  dados.sort((a, b) => {
    const getPrioridade = (item) => {
      const temVencida = item.parcelas && item.parcelas.some(p => (p.vencida || p.temMulta) && !p.pago);
      if (temVencida) return 1;
      if (item.resumoPago !== "Pago") return 2;
      return 3;
    };
    return getPrioridade(a) - getPrioridade(b);
  });

  cacheDados = dados;
  todosExpandidos = false;

  const painelResumo = document.getElementById("painelResumo");
  const resultadosDiv = document.getElementById("resultados");
  const paginacaoContainer = document.getElementById("paginacaoContainer");

  if (dados.length === 0) {
    if (painelResumo) painelResumo.classList.add("hidden");
    if (paginacaoContainer) paginacaoContainer.classList.add("hidden");
    if (resultadosDiv) resultadosDiv.innerHTML = "";
    return 0;
  }

  const total = dados.length;
  const quitadas = dados.filter(i => i.resumoPago === "Pago").length;

  let somaTotalPendentesCentavos = 0;
  let temAlgumaMulta = false;
  dados.forEach(item => {
    if (item.parcelas && Array.isArray(item.parcelas)) {
      item.parcelas.forEach(p => {
        if (!p.pago) {
          if (p.temMulta && p.multaCentavos > 0) temAlgumaMulta = true;
          const c = typeof p.valorAtualizadoCentavos === "number"
            ? p.valorAtualizadoCentavos
            : parseValorStringCentavos(p.valor);
          somaTotalPendentesCentavos += c;
        }
      });
    }
  });
  const somaTotalPendentes = somaTotalPendentesCentavos / 100;

  SoundFX.play("loaded");
  if (painelResumo) painelResumo.classList.remove("hidden");
  if (resultadosDiv) resultadosDiv.classList.remove("hidden");
  atualizarContadoresFiltros();
  animarEntradaPainelResumo();

  const elTotal = document.getElementById("statTotalCegs");
  const elQuit = document.getElementById("statQuitadas");
  const elPend = document.getElementById("statPendentes");

  if (elPend) elPend.classList.toggle("inad-valor-multa", temAlgumaMulta);

  animarNumero(elTotal, 0, total, null, 520, () => acionarPopIndicador(elTotal));
  setTimeout(() => {
    animarNumero(elQuit, 0, quitadas, null, 540, () => acionarPopIndicador(elQuit));
  }, 75);
  setTimeout(() => {
    animarNumero(
      elPend,
      0,
      somaTotalPendentes,
      v => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }),
      620,
      () => acionarPopIndicador(elPend)
    );
  }, 150);

  atualizarBotaoExpandir(false);
  filtrarResultados("todos", true, 160, true);
  return dados.length;
}

/* ==========================================
   TESTES EM MEMÓRIA DA ETAPA 3 (NÃO SÃO DADOS REAIS)
   ========================================== */
window.BigHugEnviosPreview = (() => {
  let backupCache = null;

  function testarMatching() {
    const mockLista = [
      { cegTipo: "nacional", ceg: "Bochechinhas do Hannie", item: "46", status: "Envio solicitado", gom: "Haney", posicaoFila: 2, metodoEnvio: "", codigoRastreio: "" },
      { cegTipo: "nacional", ceg: "Vila sésamo", item: "9", status: "Envio solicitado", gom: "Haney", posicaoFila: 3, metodoEnvio: "", codigoRastreio: "" },
      { cegTipo: "nacional", ceg: "Vila sésamo", item: "9", status: "Envio solicitado", gom: "Rena", posicaoFila: 1, metodoEnvio: "", codigoRastreio: "" },
      { cegTipo: "inter", ceg: "This & That POBs", item: "Changbin", status: "Enviado", gom: "Haney", posicaoFila: null, metodoEnvio: "Shopee", codigoRastreio: "" }
    ];

    const testes = [
      { nome: "Match único exato", ok: vincularAcompanhamentoAoItem("nacional", "Bochechinhas do Hannie", "46", mockLista)?.posicaoFila === 2 },
      { nome: "Bloqueio de duplicidade", ok: vincularAcompanhamentoAoItem("nacional", "Vila sésamo", "9", mockLista) === null },
      { nome: "Bloqueio de tipo divergente (nacional vs inter)", ok: vincularAcompanhamentoAoItem("nacional", "This & That POBs", "Changbin", mockLista) === null },
      { nome: "Bloqueio de item divergente", ok: vincularAcompanhamentoAoItem("nacional", "Bochechinhas do Hannie", "99", mockLista) === null },
      { nome: "Estado 2 sem posição na fila", ok: !renderizarBlocoAcompanhamentoEnvio({ status: "Aguardando envio", posicaoFila: 5, gom: "Haney" }).includes("lugar no formulário") },
      { nome: "Estado 3 Shopee sem código fictício", ok: renderizarBlocoAcompanhamentoEnvio({ status: "Enviado", metodoEnvio: "Shopee", codigoRastreio: "-" }).includes("Método: Shopee (rastreio disponível no aplicativo)") }
    ];

    console.table(testes);
    return testes.every(t => t.ok);
  }

  function simularEstados() {
    if (!Array.isArray(cacheDados) || cacheDados.length === 0) {
      console.warn("[SIMULAÇÃO EM MEMÓRIA] Pesquise um @ qualquer primeiro para visualizar os estados nos cards.");
      return;
    }
    if (!backupCache) {
      backupCache = JSON.parse(JSON.stringify(cacheDados));
    }

    const demos = [
      { status: "Envio solicitado", gom: "Haney", posicaoFila: 7, metodoEnvio: "", codigoRastreio: "" },
      { status: "Envio solicitado", gom: "Rena", posicaoFila: 3, metodoEnvio: "", codigoRastreio: "" },
      { status: "Aguardando envio", gom: "Haney", posicaoFila: null, metodoEnvio: "", codigoRastreio: "" },
      { status: "Enviado", gom: "Haney", posicaoFila: null, metodoEnvio: "Correios", codigoRastreio: "AV093454341BR" },
      { status: "Enviado", gom: "Haney", posicaoFila: null, metodoEnvio: "Shopee", codigoRastreio: "" }
    ];

    cacheDados.forEach((card, idx) => {
      const demo = demos[idx % demos.length];
      if (card.tipo === "inter" && Array.isArray(card.subItens) && card.subItens.length > 0) {
        card.subItens[0].acompanhamentoEnvio = demo;
        card.acompanhamentoEnvio = card.subItens.length === 1 ? demo : null;
      } else {
        card.acompanhamentoEnvio = demo;
      }
    });

    console.warn("[SIMULAÇÃO EM MEMÓRIA] Exibindo estados simulados apenas no navegador (não são dados reais). Use BigHugEnviosPreview.restaurar() para voltar ao normal.");
    filtrarResultados(filtroAtual, true, 0, true);
  }

  function restaurar() {
    if (!backupCache) return;
    cacheDados = backupCache;
    backupCache = null;
    filtrarResultados(filtroAtual, true, 0, true);
    console.info("Estado original restaurado.");
  }

  return { testarMatching, simularEstados, restaurar };
})();
