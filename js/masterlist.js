/* Vitrine Pública: Masterlist de CEGs — Etapa 1 Otimizada (Somente Leitura)
   - Consultas paralelas (Hub Inter + Satélite Nacional) com Promise.allSettled()
   - Cache em sessionStorage com revalidação obrigatória em segundo plano
   - Dropdown agrupado por categoria + filtros por categoria e status
   - Detalhes sob demanda + Fotos do Set carregadas de forma independente
   - Proteção contra requisições duplicadas e sobrescrita por respostas antigas */
const MasterlistPublico = (() => {
  const SESSION_KEY = "bighug_ml_indice_v2";
  const TIMEOUT_INDICE_MS = 14000;
  const TIMEOUT_DETALHE_MS = 15000;
  const TIMEOUT_FOTOS_MS = 12000;

  let cegsIndice = [];
  let atualizadoEm = "";
  let carregandoIndice = false;
  let jaCarregou = false;

  let filtroTipo = "todos"; // 'todos' | 'nacional' | 'inter'
  let filtroStatus = "todos";

  let cegAberta = null;            // objeto completo da CEG aberta
  let chaveSelecionadaAtual = "";  // ex: "nacional||12345"
  let detalheCache = {};           // { chave: cegDetalhe }
  let fotosCache = {};             // { chave: [{ url, nome }] }
  let filtroBuscaParticipante = "";
  let fotosLightboxAtual = [];

  /* Controle anti-duplicidade e anti-corrida (Ajuste D) */
  let selecaoTokenAtual = 0;
  let carregandoDetalheChave = "";
  let abortDetalheAtual = null;
  let abortFotosAtual = null;

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function norm(str) {
    return String(str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();
  }

  function chaveCeg(tipo, sheetId, nome) {
    return `${tipo}||${sheetId || norm(nome)}`;
  }

  function fetchComTimeout(url, timeoutMs, signalExterno) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    if (signalExterno && controller) {
      if (signalExterno.aborted) controller.abort();
      else signalExterno.addEventListener("abort", () => controller.abort(), { once: true });
    }

    return fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller ? controller.signal : undefined
    })
      .then(res => {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .finally(() => {
        if (timer) clearTimeout(timer);
      });
  }

  function corStatusBadge(status) {
    const s = norm(status);
    if (!s) return "bg-soft-bg text-soft-muted border-soft-border";
    if (s.includes("conclu") || s.includes("enviado") || s.includes("finalizada") || s === "pago") {
      return "bg-soft-mint-soft text-soft-mint-deep border-soft-mint-border";
    }
    if (s.includes("na gom") || s.includes("solicitar")) {
      return "bg-soft-pink-soft text-soft-pink-deep border-soft-pink-border";
    }
    if (s.includes("a pagar") || s.includes("aguardando pagamento") || s.includes("pendente")) {
      return "bg-soft-yellow-soft text-soft-yellow-deep border-soft-yellow-border";
    }
    if (s.includes("wh") || s.includes("warehouse") || s.includes("caminho") || s.includes("indo") || s.includes("recolhendo")) {
      return "bg-soft-lilac-soft text-soft-lilac-deep border-soft-lilac-border";
    }
    return "bg-soft-blue-soft text-soft-blue-deep border-soft-blue-border";
  }

  function lerSessionCache() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.cegs) || parsed.cegs.length === 0) return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function salvarSessionCache(lista, dataHora) {
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({
        cegs: lista,
        atualizadoEm: dataHora || "",
        salvoEmMs: Date.now()
      }));
    } catch (e) {}
  }

  function limparSessionCache() {
    try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
  }

  function mostrarAvisoFonte(msg) {
    const el = document.getElementById("mlBannerStatusFonte");
    if (!el) return;
    if (!msg) {
      el.classList.add("hidden");
      el.textContent = "";
    } else {
      el.textContent = msg;
      el.classList.remove("hidden");
    }
  }

  function setRevalidando(ativo) {
    const el = document.getElementById("mlRevalidandoBadge");
    if (el) el.classList.toggle("hidden", !ativo);
  }

  function renderizarSkeletonLista() {
    const listaEl = document.getElementById("mlListaCegs");
    if (!listaEl) return;
    listaEl.innerHTML = [0, 1, 2, 3].map(i => `
      <div class="bg-white rounded-3xl border border-soft-border p-5 space-y-3 shadow-card">
        <div class="flex justify-between"><div class="h-5 w-24 rounded-full skeleton-soft"></div><div class="h-5 w-24 rounded-full skeleton-soft"></div></div>
        <div class="h-5 w-3/4 rounded-xl skeleton-soft"></div>
        <div class="h-8 w-full rounded-2xl skeleton-soft"></div>
      </div>`).join("");
  }

  async function inicializar(forcar = false) {
    if (forcar) {
      await carregarIndice(true);
      return;
    }

    if (!jaCarregou) {
      const cached = lerSessionCache();
      if (cached) {
        cegsIndice = cached.cegs;
        atualizadoEm = cached.atualizadoEm || "";
        jaCarregou = true;
        atualizarContadoresETabs();
        popularSelectStatus();
        popularDropdownCegs();
        renderizarLista();
        const elSync = document.getElementById("mlAtualizadoEm");
        if (elSync && atualizadoEm) elSync.textContent = `Última verificação: ${atualizadoEm}`;
        /* Revalida obrigatoriamente em segundo plano (sessionStorage nunca é fonte oficial) */
        carregarIndice(false, true);
        return;
      }
      await carregarIndice(false, false);
    } else {
      /* Ao voltar à aba na mesma sessão, revalida discretamente em segundo plano */
      if (cegAberta) renderizarDetalhe(cegAberta);
      else renderizarLista();
      carregarIndice(false, true);
    }
  }

  async function carregarIndice(forcar = false, silencioso = false) {
    if (carregandoIndice) return;
    carregandoIndice = true;

    const btnAt = document.getElementById("btnMlAtualizar");
    if (forcar) {
      limparSessionCache();
      detalheCache = {};
      fotosCache = {};
    }

    if (btnAt && !silencioso) {
      btnAt.disabled = true;
      btnAt.textContent = "Atualizando...";
    }
    if (silencioso) {
      setRevalidando(true);
    } else if (!jaCarregou || forcar) {
      if (!cegAberta) renderizarSkeletonLista();
    }

    const qs = `${forcar ? "&forcar=1" : ""}&t=${Date.now()}`;
    const reqNac = (typeof API_URL_NACIONAL === "string" && API_URL_NACIONAL.startsWith("https://"))
      ? fetchComTimeout(`${API_URL_NACIONAL}?action=masterlistIndiceNacional${qs}`, TIMEOUT_INDICE_MS)
      : Promise.reject(new Error("URL Nacional não configurada"));

    const reqInter = (typeof API_URL_INTER === "string" && API_URL_INTER.startsWith("https://"))
      ? fetchComTimeout(`${API_URL_INTER}?action=masterlistIndiceInter${qs}`, TIMEOUT_INDICE_MS)
      : Promise.reject(new Error("URL Internacional não configurada"));

    try {
      /* Ajuste C: falhas independentes via Promise.allSettled() */
      const [resNac, resInter] = await Promise.allSettled([reqNac, reqInter]);

      const okNac = resNac.status === "fulfilled" && resNac.value && resNac.value.sucesso && Array.isArray(resNac.value.cegs);
      const okInter = resInter.status === "fulfilled" && resInter.value && resInter.value.sucesso && Array.isArray(resInter.value.cegs);

      if (!okNac && !okInter) {
        if (!silencioso) {
          mostrarAvisoFonte("");
          const listaEl = document.getElementById("mlListaCegs");
          if (listaEl && !cegAberta) {
            listaEl.innerHTML = `
              <div class="col-span-full bg-white rounded-3xl border border-soft-pink-border p-8 text-center text-xs font-bold text-soft-pink-deep shadow-card">
                Não foi possível carregar as planilhas da Masterlist agora. Tente clicar em Atualizar em instantes.
              </div>`;
          }
          if (typeof mostrarToast === "function") mostrarToast("Falha ao consultar as planilhas da Masterlist.", "erro");
        }
        return;
      }

      const listaNac = okNac ? resNac.value.cegs : [];
      const listaInter = okInter ? resInter.value.cegs : [];

      if (!okNac) {
        mostrarAvisoFonte("Aviso: a planilha de CEGs Nacionais está temporariamente indisponível. Exibindo as CEGs Internacionais.");
      } else if (!okInter) {
        mostrarAvisoFonte("Aviso: a planilha de CEGs Internacionais está temporariamente indisponível. Exibindo as CEGs Nacionais.");
      } else {
        mostrarAvisoFonte("");
      }

      const novaLista = listaNac.concat(listaInter);
      const novoSync = (okInter && resInter.value.atualizadoEm) || (okNac && resNac.value.atualizadoEm) || "";

      cegsIndice = novaLista;
      atualizadoEm = novoSync;
      jaCarregou = true;

      /* Só grava no sessionStorage quando ambas as fontes responderam com sucesso */
      if (okNac && okInter) {
        salvarSessionCache(novaLista, novoSync);
      }

      atualizarContadoresETabs();
      popularSelectStatus();
      popularDropdownCegs();

      const elSync = document.getElementById("mlAtualizadoEm");
      if (elSync && atualizadoEm) elSync.textContent = `Sincronizado em ${atualizadoEm}`;

      if (forcar && cegAberta) {
        await abrirCeg(cegAberta.cegTipo, cegAberta.sheetId, cegAberta.cegNome, true);
      } else if (!cegAberta) {
        renderizarLista();
      }
    } finally {
      carregandoIndice = false;
      setRevalidando(false);
      if (btnAt) {
        btnAt.disabled = false;
        btnAt.textContent = "Atualizar";
      }
    }
  }

  function atualizarContadoresETabs() {
    const total = cegsIndice.length;
    const nac = cegsIndice.filter(c => c.cegTipo === "nacional").length;
    const inter = cegsIndice.filter(c => c.cegTipo === "inter").length;

    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
    setTxt("mlCountTodos", total);
    setTxt("mlCountNac", nac);
    setTxt("mlCountInter", inter);

    const estilos = {
      todos: {
        ativo: "bg-soft-pink text-white border-soft-pink shadow-soft-btn",
        inativo: "bg-soft-bg text-soft-muted hover:bg-soft-pink-soft border-soft-border"
      },
      nacional: {
        ativo: "bg-soft-blue text-white border-soft-blue shadow-[0_6px_16px_-6px_rgba(107,174,227,0.55)]",
        inativo: "bg-soft-bg text-soft-muted hover:bg-soft-blue-soft border-soft-border"
      },
      inter: {
        ativo: "bg-soft-lilac text-white border-soft-lilac shadow-[0_6px_16px_-6px_rgba(158,122,232,0.55)]",
        inativo: "bg-soft-bg text-soft-muted hover:bg-soft-lilac-soft border-soft-border"
      }
    };

    ["todos", "nacional", "inter"].forEach(k => {
      const btn = document.getElementById(`ml-tab-${k}`);
      if (!btn) return;
      const ativo = k === filtroTipo;
      btn.className = `btn-interactive inline-flex items-center gap-1.5 text-xs font-bold px-4 py-2 rounded-full border cursor-pointer ${ativo ? estilos[k].ativo : estilos[k].inativo}`;
    });
  }

  function popularSelectStatus() {
    const sel = document.getElementById("mlFiltroStatus");
    if (!sel) return;
    const setSt = new Set();
    cegsIndice.forEach(c => {
      if (c.status && String(c.status).trim()) setSt.add(String(c.status).trim());
    });
    const lista = Array.from(setSt).sort((a, b) => a.localeCompare(b, "pt-BR"));
    const atual = filtroStatus;
    sel.innerHTML = `<option value="todos">Todos os status (${lista.length})</option>` +
      lista.map(st => `<option value="${esc(st)}">${esc(st)}</option>`).join("");
    if (lista.includes(atual)) sel.value = atual;
    else { sel.value = "todos"; filtroStatus = "todos"; }
  }

  function obterFiltradas() {
    return cegsIndice.filter(c => {
      if (filtroTipo !== "todos" && c.cegTipo !== filtroTipo) return false;
      if (filtroStatus !== "todos" && c.status !== filtroStatus) return false;
      return true;
    });
  }

  function popularDropdownCegs() {
    const sel = document.getElementById("mlSelectCeg");
    if (!sel) return;

    const filtradas = obterFiltradas();
    if (filtradas.length === 0) {
      sel.disabled = true;
      sel.innerHTML = `<option value="">Nenhuma CEG disponível para este filtro</option>`;
      return;
    }

    sel.disabled = false;
    let html = `<option value="">Selecione uma CEG (${filtradas.length} disponíveis)...</option>`;

    const montarOpcao = (c, incluirTag) => {
      const val = chaveCeg(c.cegTipo, c.sheetId, c.cegNome);
      const tag = incluirTag ? (c.cegTipo === "inter" ? "[Internacional] " : "[Nacional] ") : "";
      const st = c.status ? ` — ${c.status}` : "";
      return `<option value="${esc(val)}">${esc(tag + c.cegNome + st)}</option>`;
    };

    if (filtroTipo === "todos") {
      const nac = filtradas.filter(c => c.cegTipo === "nacional");
      const inter = filtradas.filter(c => c.cegTipo === "inter");
      if (nac.length > 0) {
        html += `<optgroup label="CEGs Nacionais (${nac.length})">${nac.map(c => montarOpcao(c, true)).join("")}</optgroup>`;
      }
      if (inter.length > 0) {
        html += `<optgroup label="CEGs Internacionais (${inter.length})">${inter.map(c => montarOpcao(c, true)).join("")}</optgroup>`;
      }
    } else {
      html += filtradas.map(c => montarOpcao(c, true)).join("");
    }

    sel.innerHTML = html;

    if (chaveSelecionadaAtual && filtradas.some(c => chaveCeg(c.cegTipo, c.sheetId, c.cegNome) === chaveSelecionadaAtual)) {
      sel.value = chaveSelecionadaAtual;
    } else {
      sel.value = "";
    }
  }

  function filtrarTipo(tipo) {
    SoundFX.play("filter");
    filtroTipo = tipo;
    atualizarContadoresETabs();
    popularDropdownCegs();
    if (cegAberta && tipo !== "todos" && cegAberta.cegTipo !== tipo) {
      voltarParaLista(true);
    } else if (!cegAberta) {
      renderizarLista();
    }
  }

  function filtrarStatus(st) {
    SoundFX.play("filter");
    filtroStatus = st || "todos";
    popularDropdownCegs();
    if (cegAberta && filtroStatus !== "todos" && cegAberta.status !== filtroStatus) {
      voltarParaLista(true);
    } else if (!cegAberta) {
      renderizarLista();
    }
  }

  function selecionarCegDropdown(val) {
    if (!val) {
      voltarParaLista(true);
      return;
    }
    const alvo = cegsIndice.find(c => chaveCeg(c.cegTipo, c.sheetId, c.cegNome) === val);
    if (!alvo) return;
    abrirCeg(alvo.cegTipo, alvo.sheetId, alvo.cegNome, false);
  }

  function montarCardCeg(c, idx) {
    const ehInter = c.cegTipo === "inter";
    const badgeTipo = ehInter
      ? `<span class="inline-flex items-center gap-1 text-[10px] font-bold text-soft-lilac-deep bg-soft-lilac-soft border border-soft-lilac-border px-2.5 py-0.5 rounded-full">Internacional</span>`
      : `<span class="inline-flex items-center gap-1 text-[10px] font-bold text-soft-blue-deep bg-soft-blue-soft border border-soft-blue-border px-2.5 py-0.5 rounded-full">Nacional</span>`;

    const badgeSt = `<span class="text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${corStatusBadge(c.status)}">${esc(c.status || "Status não informado")}</span>`;

    const prazosChips = [];
    if (c.prazos?.item) prazosChips.push(`<span><strong>Prazo:</strong> ${esc(c.prazos.item)}</span>`);
    if (c.prazos?.frete) prazosChips.push(`<span><strong>Frete:</strong> ${esc(c.prazos.frete)}</span>`);
    if (c.prazos?.taxa) prazosChips.push(`<span><strong>Taxa:</strong> ${esc(c.prazos.taxa)}</span>`);

    const nomeJs = String(c.cegNome || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");

    return `
      <button
        type="button"
        onclick="MasterlistPublico.abrirCeg('${c.cegTipo}', ${c.sheetId}, '${nomeJs}', false)"
        style="--delay: ${Math.min(idx * 25, 220)}ms;"
        class="ml-card ceg-card-enter group text-left bg-white rounded-3xl border border-soft-border hover:border-soft-pink-border p-5 shadow-card flex flex-col justify-between gap-3 cursor-pointer">
        <div class="space-y-2.5 w-full">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            ${badgeTipo}
            ${badgeSt}
          </div>

          <h3 class="font-display text-base sm:text-lg font-semibold text-soft-ink group-hover:text-soft-pink-deep transition-colors leading-snug line-clamp-2">
            ${esc(c.cegNome)}
          </h3>

          ${prazosChips.length > 0 ? `
            <div class="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-soft-muted bg-soft-bg border border-soft-divider rounded-2xl px-3 py-2">
              ${prazosChips.join("")}
            </div>` : ``}
        </div>

        <div class="pt-2.5 border-t border-soft-divider w-full flex items-center justify-between">
          <div class="flex gap-1.5">
            ${c.temFrete ? `<span class="text-[10px] font-bold text-soft-muted bg-soft-bg border border-soft-border px-2 py-0.5 rounded-full">Frete</span>` : ``}
            ${c.temTaxa ? `<span class="text-[10px] font-bold text-soft-yellow-deep bg-soft-yellow-soft border border-soft-yellow-border px-2 py-0.5 rounded-full">Taxa RF</span>` : ``}
            ${c.layoutCompativel === false ? `<span class="text-[10px] font-bold text-soft-yellow-deep bg-soft-yellow-soft border border-soft-yellow-border px-2 py-0.5 rounded-full">Conferir layout</span>` : ``}
          </div>
          <span class="text-[11px] font-bold text-soft-pink-deep group-hover:translate-x-0.5 transition-transform">Ver tabela →</span>
        </div>
      </button>`;
  }

  function renderizarLista() {
    const wrapLista = document.getElementById("mlWrapLista");
    const wrapDetalhe = document.getElementById("mlWrapDetalhe");
    const container = document.getElementById("mlListaCegs");
    if (!container) return;

    if (wrapLista) wrapLista.classList.remove("hidden");
    if (wrapDetalhe) wrapDetalhe.classList.add("hidden");

    const filtradas = obterFiltradas();
    if (filtradas.length === 0) {
      container.innerHTML = `
        <div class="col-span-full bg-white rounded-3xl border border-soft-border p-10 text-center space-y-1.5 shadow-card">
          <p class="font-display text-base font-semibold text-soft-ink">Nenhuma CEG disponível</p>
          <p class="text-xs text-soft-muted">Nenhuma CEG corresponde aos filtros selecionados no momento.</p>
        </div>`;
      return;
    }

    if (filtroTipo === "todos") {
      const nac = filtradas.filter(c => c.cegTipo === "nacional");
      const inter = filtradas.filter(c => c.cegTipo === "inter");
      let html = "";

      if (nac.length > 0) {
        html += `
          <div class="col-span-full flex items-center gap-2 pt-1">
            <span class="w-2.5 h-2.5 rounded-full bg-soft-blue"></span>
            <h3 class="font-display text-base font-semibold text-soft-ink">CEGs Nacionais</h3>
            <span class="text-[11px] font-bold text-soft-blue-deep bg-soft-blue-soft border border-soft-blue-border px-2.5 py-0.5 rounded-full tabular-nums">${nac.length}</span>
          </div>`;
        html += nac.map((c, i) => montarCardCeg(c, i)).join("");
      }

      if (inter.length > 0) {
        html += `
          <div class="col-span-full flex items-center gap-2 ${nac.length > 0 ? "pt-4" : "pt-1"}">
            <span class="w-2.5 h-2.5 rounded-full bg-soft-lilac"></span>
            <h3 class="font-display text-base font-semibold text-soft-ink">CEGs Internacionais</h3>
            <span class="text-[11px] font-bold text-soft-lilac-deep bg-soft-lilac-soft border border-soft-lilac-border px-2.5 py-0.5 rounded-full tabular-nums">${inter.length}</span>
          </div>`;
        html += inter.map((c, i) => montarCardCeg(c, i)).join("");
      }

      container.innerHTML = html;
    } else {
      container.innerHTML = filtradas.map((c, i) => montarCardCeg(c, i)).join("");
    }
  }

  function renderizarSkeletonDetalhe(nomeCeg) {
    const corpo = document.getElementById("mlDetalheCorpo");
    if (!corpo) return;
    corpo.innerHTML = `
      <div class="bg-white rounded-[28px] border border-soft-border p-6 space-y-4 shadow-card">
        <div class="flex items-center justify-between gap-2">
          <div class="space-y-2 flex-1">
            <div class="h-5 w-32 rounded-full skeleton-soft"></div>
            <div class="h-7 w-2/3 rounded-xl skeleton-soft"></div>
          </div>
        </div>
        <div class="space-y-2 pt-2">
          <div class="h-10 w-full rounded-2xl skeleton-soft"></div>
          <div class="h-10 w-full rounded-2xl skeleton-soft"></div>
          <div class="h-10 w-full rounded-2xl skeleton-soft"></div>
        </div>
        <p class="text-center text-xs font-semibold text-soft-muted">Carregando tabela de ${esc(nomeCeg)}...</p>
      </div>`;
  }

  /* ==========================================
     CARREGAMENTO DE DETALHE + FOTOS INDEPENDENTES (AJUSTE D)
     ========================================== */
  async function abrirCeg(tipo, sheetId, cegNome, forcar = false) {
    const chave = chaveCeg(tipo, sheetId, cegNome);

    /* Evita chamada repetida enquanto a mesma seleção já está carregando */
    if (!forcar && carregandoDetalheChave === chave) return;

    SoundFX.play("click");
    filtroBuscaParticipante = "";
    chaveSelecionadaAtual = chave;

    const sel = document.getElementById("mlSelectCeg");
    if (sel && sel.value !== chave) sel.value = chave;

    const wrapLista = document.getElementById("mlWrapLista");
    const wrapDetalhe = document.getElementById("mlWrapDetalhe");
    if (wrapLista) wrapLista.classList.add("hidden");
    if (wrapDetalhe) wrapDetalhe.classList.remove("hidden");

    /* Cancela requisições anteriores para impedir sobrescrita em trocas rápidas */
    if (abortDetalheAtual) { try { abortDetalheAtual.abort(); } catch (e) {} }
    if (abortFotosAtual) { try { abortFotosAtual.abort(); } catch (e) {} }

    const tokenReq = ++selecaoTokenAtual;
    abortDetalheAtual = typeof AbortController !== "undefined" ? new AbortController() : null;
    abortFotosAtual = typeof AbortController !== "undefined" ? new AbortController() : null;

    if (forcar) {
      delete detalheCache[chave];
      delete fotosCache[chave];
    }

    /* 1. Dispara carregamento independente das fotos em paralelo */
    const promessaFotos = carregarFotosIndependente(tipo, cegNome, chave, tokenReq, abortFotosAtual ? abortFotosAtual.signal : null);

    /* 2. Carrega detalhes (ou usa cache em memória se não forçado) */
    if (!forcar && detalheCache[chave]) {
      cegAberta = detalheCache[chave];
      renderizarDetalhe(cegAberta);
      await promessaFotos;
      return;
    }

    carregandoDetalheChave = chave;
    renderizarSkeletonDetalhe(cegNome);

    try {
      const qs = `sheetId=${encodeURIComponent(sheetId)}&ceg=${encodeURIComponent(cegNome)}${forcar ? "&forcar=1" : ""}&t=${Date.now()}`;
      const urlDetalhe = (tipo === "nacional" && typeof API_URL_NACIONAL === "string" && API_URL_NACIONAL.startsWith("https://"))
        ? `${API_URL_NACIONAL}?action=masterlistDetalheNacional&${qs}`
        : `${API_URL_INTER}?action=masterlistDetalhe&tipo=${encodeURIComponent(tipo)}&${qs}`;

      const json = await fetchComTimeout(urlDetalhe, TIMEOUT_DETALHE_MS, abortDetalheAtual ? abortDetalheAtual.signal : null);

      /* Descarta resposta antiga se o usuário já trocou para outra CEG */
      if (tokenReq !== selecaoTokenAtual) return;
      if (!json || !json.sucesso || !json.ceg) throw new Error(json?.erro || "Erro ao carregar detalhes da CEG.");

      detalheCache[chave] = json.ceg;
      cegAberta = json.ceg;
      renderizarDetalhe(cegAberta);
    } catch (err) {
      if (tokenReq !== selecaoTokenAtual) return;
      if (err && err.name === "AbortError") return;
      const corpo = document.getElementById("mlDetalheCorpo");
      if (corpo) {
        corpo.innerHTML = `
          <div class="bg-white rounded-3xl border border-soft-pink-border p-8 text-center text-xs font-bold text-soft-pink-deep shadow-card">
            Não foi possível abrir esta CEG: ${esc(err.message)}
          </div>`;
      }
    } finally {
      if (carregandoDetalheChave === chave) carregandoDetalheChave = "";
    }

    await promessaFotos;
  }

  async function carregarFotosIndependente(tipo, cegNome, chave, tokenReq, signal) {
    if (fotosCache[chave]) {
      if (tokenReq === selecaoTokenAtual) renderizarSecaoFotos(cegNome, fotosCache[chave], false);
      return;
    }

    try {
      const baseApi = tipo === "nacional" ? API_URL_NACIONAL : API_URL_INTER;
      if (!baseApi || !baseApi.startsWith("https://")) return;

      const url = `${baseApi}?action=fotos&ceg=${encodeURIComponent(cegNome)}&t=${Date.now()}`;
      const fotos = await fetchComTimeout(url, TIMEOUT_FOTOS_MS, signal);

      if (tokenReq !== selecaoTokenAtual) return;
      const lista = Array.isArray(fotos) ? fotos : [];
      fotosCache[chave] = lista;
      renderizarSecaoFotos(cegNome, lista, false);
    } catch (err) {
      if (tokenReq !== selecaoTokenAtual) return;
      if (err && err.name === "AbortError") return;
      renderizarSecaoFotos(cegNome, [], true);
    }
  }

  function renderizarSecaoFotos(cegNome, fotos, houveErro) {
    const slot = document.getElementById("mlFotosSetSlot");
    if (!slot) return;

    if (houveErro) {
      slot.innerHTML = `
        <div class="bg-white rounded-3xl border border-soft-border shadow-card p-5 text-center text-xs font-semibold text-soft-muted">
          Não foi possível carregar a foto do set agora.
        </div>`;
      return;
    }

    const lista = Array.isArray(fotos) ? fotos : [];
    fotosLightboxAtual = lista.map(f => ({ url: f.url, nome: `${cegNome} — ${f.nome || "Foto do Set"}` }));

    if (lista.length === 0) {
      slot.innerHTML = `
        <div class="bg-white rounded-3xl border border-soft-border shadow-card p-6 text-center text-xs font-semibold text-soft-faint">
          Foto do set ainda não cadastrada para esta CEG.
        </div>`;
      return;
    }

    slot.innerHTML = `
      <div class="bg-white rounded-3xl border border-soft-border shadow-card p-5 space-y-3.5">
        <div class="flex items-center justify-between gap-2">
          <h4 class="font-display text-base font-semibold text-soft-ink">Foto do Set</h4>
          <span class="text-[11px] font-semibold text-soft-faint">Clique na imagem para ampliar</span>
        </div>
        <div class="grid grid-cols-1 ${lista.length > 1 ? "sm:grid-cols-2" : ""} gap-3.5">
          ${lista.map((f, idx) => `
            <button
              type="button"
              onclick="MasterlistPublico.abrirFotoLightbox(${idx}, this.querySelector('img'))"
              class="ml-set-photo group relative w-full overflow-hidden rounded-2xl bg-soft-bg border border-soft-divider hover:border-soft-pink-border cursor-zoom-in block">
              <img
                src="${esc(f.url)}"
                alt="Foto do set — ${esc(cegNome)}"
                loading="lazy"
                class="w-full max-h-[520px] object-contain mx-auto transition-transform duration-300 group-hover:scale-[1.02]">
            </button>`).join("")}
        </div>
      </div>`;
  }

  function voltarParaLista(silencioso = false) {
    if (!silencioso) SoundFX.play("back");
    selecaoTokenAtual++;
    if (abortDetalheAtual) { try { abortDetalheAtual.abort(); } catch (e) {} }
    if (abortFotosAtual) { try { abortFotosAtual.abort(); } catch (e) {} }
    carregandoDetalheChave = "";
    cegAberta = null;
    chaveSelecionadaAtual = "";
    filtroBuscaParticipante = "";

    const sel = document.getElementById("mlSelectCeg");
    if (sel) sel.value = "";
    renderizarLista();
  }

  function atualizarBuscaParticipante(val) {
    filtroBuscaParticipante = String(val || "");
    const areaBlocos = document.getElementById("mlDetalheBlocos");
    if (areaBlocos && cegAberta) {
      areaBlocos.innerHTML = montarHtmlBlocos(cegAberta);
    }
  }

  function badgePg(valObj) {
    if (!valObj || !valObj.val) return `<span class="text-soft-faint text-[11px]">—</span>`;
    if (!valObj.hasPg) return `<span class="text-[10px] font-semibold text-soft-faint">—</span>`;
    if (valObj.pago) {
      return `<span class="inline-flex items-center gap-1 text-[10px] font-bold bg-soft-mint-soft text-soft-mint-deep border border-soft-mint-border px-2 py-0.5 rounded-full">✓ Pago</span>`;
    }
    return `<span class="inline-flex items-center gap-1 text-[10px] font-bold bg-soft-yellow-soft text-soft-yellow-deep border border-soft-yellow-border px-2 py-0.5 rounded-full">Pendente</span>`;
  }

  function montarHtmlBlocos(ceg) {
    if (ceg.layoutCompativel === false) {
      return `
        <div class="bg-soft-yellow-soft border border-soft-yellow-border rounded-3xl p-6 text-center text-xs font-semibold text-soft-yellow-deep shadow-card">
          ${esc(ceg.avisoLayout || "Esta aba possui um layout diferente do padrão automático.")}
        </div>`;
    }

    const blocos = Array.isArray(ceg.blocos) ? ceg.blocos : [];
    const termo = norm(filtroBuscaParticipante);

    if (blocos.length === 0) {
      return `<div class="bg-white rounded-3xl border border-soft-border p-8 text-center text-xs font-semibold text-soft-muted shadow-card">Nenhum participante cadastrado nesta CEG ainda.</div>`;
    }

    let algumResultado = false;
    const htmlBlocos = blocos.map(bloco => {
      const linhasFiltradas = (bloco.linhas || []).filter(l => {
        if (!termo) return true;
        return norm(`${l.joiner} ${l.item}`).includes(termo);
      });

      if (linhasFiltradas.length === 0) return "";
      algumResultado = true;

      const colunas = bloco.colunas || [];
      const thExtras = colunas.map(col => `
        <th class="px-3 py-3 text-right whitespace-nowrap">${esc(col.titulo)}</th>
        ${col.hasPg ? `<th class="px-3 py-3 text-center whitespace-nowrap">Pg?</th>` : ``}
      `).join("");

      const trs = linhasFiltradas.map(l => {
        const tdsExtras = colunas.map((col, cIdx) => {
          const vObj = (l.valores && l.valores[cIdx]) ? l.valores[cIdx] : { val: "", pago: false, hasPg: col.hasPg };
          return `
            <td class="px-3 py-2.5 text-right text-xs font-bold tabular-nums whitespace-nowrap ${vObj.val ? "text-soft-ink" : "text-soft-faint"}">${vObj.val ? esc(vObj.val) : "—"}</td>
            ${col.hasPg ? `<td class="px-3 py-2.5 text-center whitespace-nowrap">${badgePg(vObj)}</td>` : ``}
          `;
        }).join("");

        return `
          <tr class="ml-table-row border-b border-soft-divider last:border-b-0">
            <td class="px-4 py-2.5 text-xs font-bold text-soft-ink whitespace-nowrap">${esc(l.joiner)}</td>
            <td class="px-3 py-2.5 text-xs font-semibold text-soft-muted min-w-[140px]">${esc(l.item)}</td>
            ${tdsExtras}
          </tr>`;
      }).join("");

      return `
        <div class="bg-white rounded-3xl border border-soft-border shadow-card overflow-hidden">
          ${bloco.tituloBloco ? `
            <div class="px-5 py-3 bg-soft-blush/70 border-b border-soft-divider flex items-center justify-between gap-2">
              <h4 class="font-display text-sm font-semibold text-soft-pink-deep">${esc(bloco.tituloBloco)}</h4>
              <span class="text-[11px] font-bold text-soft-muted tabular-nums">${linhasFiltradas.length} ${linhasFiltradas.length === 1 ? "linha" : "linhas"}</span>
            </div>` : ``}
          <div class="overflow-x-auto custom-scroll">
            <table class="ml-table w-full text-left border-collapse">
              <thead>
                <tr class="bg-soft-bg border-b border-soft-divider text-[11px] font-bold uppercase tracking-wider text-soft-muted">
                  <th class="px-4 py-3 whitespace-nowrap">Joiner</th>
                  <th class="px-3 py-3 whitespace-nowrap">Item</th>
                  ${thExtras}
                </tr>
              </thead>
              <tbody>${trs}</tbody>
            </table>
          </div>
        </div>`;
    }).join("");

    if (!algumResultado) {
      return `<div class="bg-white rounded-3xl border border-soft-border p-8 text-center text-xs font-semibold text-soft-muted shadow-card">Nenhum participante corresponde à busca "${esc(filtroBuscaParticipante)}".</div>`;
    }

    return htmlBlocos;
  }

  function renderizarDetalhe(ceg) {
    const corpo = document.getElementById("mlDetalheCorpo");
    if (!corpo || !ceg) return;

    const ehInter = ceg.cegTipo === "inter";
    const badgeTipo = ehInter
      ? `<span class="text-[11px] font-bold text-soft-lilac-deep bg-soft-lilac-soft border border-soft-lilac-border px-3 py-0.5 rounded-full">CEG Internacional</span>`
      : `<span class="text-[11px] font-bold text-soft-blue-deep bg-soft-blue-soft border border-soft-blue-border px-3 py-0.5 rounded-full">CEG Nacional</span>`;

    const badgeSt = `<span class="text-[11px] font-bold px-3 py-0.5 rounded-full border ${corStatusBadge(ceg.status)}">${esc(ceg.status || "Status não informado")}</span>`;

    const prazosHtml = [];
    if (ceg.prazos?.item) {
      prazosHtml.push(`<span class="inline-flex items-center gap-1.5 text-xs font-semibold text-soft-ink bg-soft-bg border border-soft-border px-3 py-1.5 rounded-full"><strong>Prazo:</strong> ${esc(ceg.prazos.item)}</span>`);
    }
    if (ceg.prazos?.frete) {
      prazosHtml.push(`<span class="inline-flex items-center gap-1.5 text-xs font-semibold text-soft-blue-deep bg-soft-blue-soft border border-soft-blue-border px-3 py-1.5 rounded-full"><strong>Frete:</strong> ${esc(ceg.prazos.frete)}</span>`);
    }
    if (ceg.prazos?.taxa) {
      prazosHtml.push(`<span class="inline-flex items-center gap-1.5 text-xs font-semibold text-soft-yellow-deep bg-soft-yellow-soft border border-soft-yellow-border px-3 py-1.5 rounded-full"><strong>Taxa RF:</strong> ${esc(ceg.prazos.taxa)}</span>`);
    }
    if (ceg.dataChegada) {
      prazosHtml.push(`<span class="inline-flex items-center gap-1.5 text-xs font-semibold text-soft-pink-deep bg-soft-pink-soft border border-soft-pink-border px-3 py-1.5 rounded-full"><strong>Chegou em:</strong> ${esc(ceg.dataChegada)}</span>`);
    }
    if (ceg.prazoEnvio) {
      prazosHtml.push(`<span class="inline-flex items-center gap-1.5 text-xs font-semibold text-soft-pink-deep bg-soft-pink-soft border border-soft-pink-border px-3 py-1.5 rounded-full"><strong>Solicitar envio até:</strong> ${esc(ceg.prazoEnvio)}</span>`);
    }

    const nomeJs = String(ceg.cegNome || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const chave = chaveCeg(ceg.cegTipo, ceg.sheetId, ceg.cegNome);

    corpo.innerHTML = `
      <div class="space-y-4">
        <div class="bg-white rounded-[28px] border border-soft-border shadow-card p-5 sm:p-6 relative overflow-hidden space-y-3.5">
          <div class="absolute top-0 inset-x-0 h-1 bg-gradient-to-r ${ehInter ? "from-soft-lilac-pastel via-soft-pink-pastel to-soft-blue-pastel" : "from-soft-blue-pastel via-soft-pink-pastel to-soft-yellow-pastel"}"></div>

          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="space-y-1.5 min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                ${badgeTipo}
                ${badgeSt}
              </div>
              <h3 class="font-display text-2xl sm:text-3xl font-semibold text-soft-ink leading-tight">${esc(ceg.cegNome)}</h3>
            </div>

            <button
              type="button"
              data-ripple
              onclick="MasterlistPublico.abrirCeg('${ceg.cegTipo}', ${ceg.sheetId}, '${nomeJs}', true)"
              class="btn-interactive text-xs font-bold text-soft-blue-deep bg-soft-blue-soft hover:bg-soft-blue-pastel/60 border border-soft-blue-border px-3.5 py-2 rounded-full cursor-pointer shrink-0">
              Sincronizar aba
            </button>
          </div>

          ${prazosHtml.length > 0 ? `<div class="flex flex-wrap gap-2 pt-1">${prazosHtml.join("")}</div>` : ``}

          <div class="pt-2 border-t border-soft-divider flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <p class="text-xs font-semibold text-soft-muted">
              ${ceg.totalParticipantes} ${ceg.totalParticipantes === 1 ? "participante" : "participantes"} •
              <strong class="text-soft-mint-deep">${ceg.parcelasPagas}/${ceg.totalParcelas}</strong> pagamentos confirmados
            </p>
            <input
              type="text"
              value="${esc(filtroBuscaParticipante)}"
              oninput="MasterlistPublico.atualizarBuscaParticipante(this.value)"
              placeholder="Filtrar @ ou item nesta CEG..."
              class="w-full sm:w-64 rounded-full border border-soft-border bg-soft-bg focus:bg-white focus:border-soft-pink focus:outline-none px-4 py-1.5 text-xs font-semibold text-soft-ink">
          </div>
        </div>

        <div id="mlDetalheBlocos" class="space-y-4">
          ${montarHtmlBlocos(ceg)}
        </div>

        <div id="mlFotosSetSlot">
          <div class="bg-white rounded-3xl border border-soft-border shadow-card p-5 space-y-3">
            <div class="h-5 w-28 rounded-full skeleton-soft"></div>
            <div class="h-44 w-full rounded-2xl skeleton-soft"></div>
          </div>
        </div>
      </div>`;

    /* Se as fotos já chegaram do carregamento paralelo, renderiza imediatamente */
    if (fotosCache[chave]) {
      renderizarSecaoFotos(ceg.cegNome, fotosCache[chave], false);
    }
  }

  function abrirFotoLightbox(idx, imgEl) {
    if (!fotosLightboxAtual || fotosLightboxAtual.length === 0) return;
    if (typeof abrirLightbox === "function") {
      abrirLightbox(fotosLightboxAtual, idx, imgEl);
    }
  }

  return {
    inicializar,
    carregarIndice,
    filtrarTipo,
    filtrarStatus,
    selecionarCegDropdown,
    abrirCeg,
    voltarParaLista,
    atualizarBuscaParticipante,
    abrirFotoLightbox
  };
})();
