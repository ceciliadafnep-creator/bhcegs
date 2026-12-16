/* Módulo Administrativo: Inadimplência, Lotes/Caixas, Extensões, Prazos em Lote, Histórico e Cores (#ce1614) */
const AdminInadimplencia = (() => {
  let dados = null;
  let carregando = false;
  let subAbaAtual = "inadimplentes"; // 'inadimplentes' | 'lotes' | 'extensoes' | 'avisos' | 'historico'

  /* Filtros da tabela de inadimplentes */
  let filtroBusca = "";
  let filtroCeg = "todas";
  let filtroCategoria = "todas";
  let ordenacaoAtual = "maior_valor"; // 'maior_valor' | 'maior_atraso'

  /* Filtros e seleção em lote na sub-aba Sem data / Avisos */
  let avisoBusca = "";
  let avisoCeg = "todas";
  let avisoCategoria = "todas";
  let avisoSelecionadosIds = new Set();
  let prazoLoteItensAlvo = [];
  let prazoLoteEdicaoItem = null;

  /* Estado do modal de detalhamento individual */
  let joinerDetalheChave = "";

  /* Estado do modal de extensão */
  let extensaoAlvo = null;

  /* Estado do modal de nova cobrança / lote */
  let novaParticipantesCeg = [];
  let novaModo = "igual"; // 'igual' | 'fixo_todas' | 'fixo_selecionadas' | 'manual' | 'selecionadas_igual' | 'selecionadas_manual' | 'avulsa'
  let novaBuscaPart = "";
  let novaConflitosPendentes = false;

  /* Estado do modal de edição de lote */
  let loteEdicaoAtual = null;
  let loteEdicaoEtapa = "editar"; // 'editar' | 'previa'
  let loteEdicaoValores = {};     // { cobId: centavos }

  /* Estado do modal de edição individual */
  let cobrancaEdicaoAtual = null;

  /* Histórico */
  let historicoCache = [];
  let histBusca = "";
  let histTipo = "";

  function escaparHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function normTexto(str) {
    return String(str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();
  }

  function formatarBRL(centavos) {
    const val = (Math.round(Number(centavos) || 0)) / 100;
    return val.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }

  function centavosParaInput(centavos) {
    const val = (Math.round(Number(centavos) || 0)) / 100;
    return val.toFixed(2).replace(".", ",");
  }

  function parseInputCentavos(str) {
    const raw = String(str || "").trim().replace(/r\$\s*/gi, "").replace(/\s+/g, "");
    if (!raw) return 0;
    let num = NaN;
    if (/^\d{1,3}(\.\d{3})*(,\d{1,2})?$/.test(raw)) {
      num = parseFloat(raw.replace(/\./g, "").replace(",", "."));
    } else if (/^\d+(,\d{1,2})?$/.test(raw)) {
      num = parseFloat(raw.replace(",", "."));
    } else if (/^\d+(\.\d{1,2})?$/.test(raw)) {
      num = parseFloat(raw);
    }
    if (isNaN(num) || num < 0) return 0;
    return Math.round(num * 100);
  }

  function isoParaDataInput(iso) {
    const m = String(iso || "").match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : "";
  }

  function isoParaHoraInput(iso) {
    const m = String(iso || "").match(/T(\d{2}:\d{2})/);
    return m ? m[1] : "19:00";
  }

  function hojeInputSP() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function rotuloCategoria(cat) {
    const m = {
      item: "Item",
      frete_nacional: "Frete Nacional",
      frete_inter: "Frete Inter",
      taxa_rf: "Taxa da RF",
      multa_planilha: "Multa"
    };
    return m[cat] || "Item";
  }

  function dividirIgualEmCentavos(totalCentavos, qtd) {
    if (qtd <= 0) return [];
    const base = Math.floor(totalCentavos / qtd);
    const resto = totalCentavos - (base * qtd);
    const arr = [];
    for (let i = 0; i < qtd; i++) {
      arr.push(base + (i < resto ? 1 : 0));
    }
    return arr;
  }

  async function apiHub(action, extra = {}) {
    return AdminPanel.postApi(API_URL_INTER, {
      action,
      token: AdminPanel.getTokenInter(),
      ...extra
    });
  }

  /* ==========================================
     INICIALIZAÇÃO E CARREGAMENTO
     ========================================== */
  async function inicializar(forcar = false) {
    if (!dados || forcar) {
      await carregar(forcar);
    } else {
      renderizarTudo();
    }
  }

  async function carregar(forcar = false) {
    if (carregando) return;
    carregando = true;

    const area = document.getElementById("inadConteudoPrincipal");
    const btnAtualizar = document.getElementById("btnInadAtualizar");
    if (btnAtualizar) {
      btnAtualizar.disabled = true;
      btnAtualizar.textContent = "Atualizando...";
    }
    if (area && !dados) {
      area.innerHTML = `<div class="bg-white rounded-3xl border border-soft-border p-10 text-center text-xs font-semibold text-soft-muted shadow-card">Consultando planilhas (Nacionais + Internacionais) e calculando pendências em tempo real...</div>`;
    }

    try {
      const res = await apiHub("adminListarInadimplencia", { forcarAtualizacao: forcar });
      if (!res || !res.sucesso) throw new Error(res?.erro || "Falha ao carregar inadimplência.");
      dados = res;
      sincronizarSelecaoAvisos();
      atualizarSelectFiltroCegs();
      renderizarTudo();

      if (joinerDetalheChave && !document.getElementById("modalAdminDetalheInadimplencia")?.classList.contains("hidden")) {
        renderizarModalDetalheJoiner(joinerDetalheChave);
      }
      if (subAbaAtual === "historico") {
        await carregarHistorico();
      }
    } catch (err) {
      if (err.message !== "Sessão expirada") {
        if (area) {
          area.innerHTML = `<div class="bg-white rounded-3xl border border-soft-pink-border p-8 text-center text-xs font-bold text-soft-pink-deep shadow-card">Erro ao carregar dados: ${escaparHtml(err.message)}</div>`;
        }
        mostrarToast("Erro ao carregar inadimplência: " + err.message, "erro");
      }
    } finally {
      carregando = false;
      if (btnAtualizar) {
        btnAtualizar.disabled = false;
        btnAtualizar.textContent = "Atualizar";
      }
    }
  }

  function sincronizarSelecaoAvisos() {
    const validos = new Set((dados?.pendenciasSemData || []).map(x => x.cobrancaId));
    Array.from(avisoSelecionadosIds).forEach(id => {
      if (!validos.has(id)) avisoSelecionadosIds.delete(id);
    });
  }

  function atualizarDadosERenderizar(novoRelatorio) {
    if (novoRelatorio && novoRelatorio.sucesso) {
      dados = novoRelatorio;
      sincronizarSelecaoAvisos();
      atualizarSelectFiltroCegs();
      renderizarTudo();
      if (joinerDetalheChave && !document.getElementById("modalAdminDetalheInadimplencia")?.classList.contains("hidden")) {
        const existe = (dados.joiners || []).some(j => j.chaveJoiner === joinerDetalheChave);
        if (existe) renderizarModalDetalheJoiner(joinerDetalheChave);
        else fecharModalSuave("modalAdminDetalheInadimplencia");
      }
    }
  }

  /* ==========================================
     RESUMO GERAL (6 CARDS) & SUB-ABAS
     ========================================== */
  function renderizarResumo() {
    if (!dados || !dados.resumo) return;
    const r = dados.resumo;
    const set = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    set("inadStatJoiners", String(r.joinersInadimplentes || 0));
    set("inadStatItens", formatarBRL(r.itensCentavos || 0));
    set("inadStatFretes", formatarBRL(r.fretesCentavos || 0));
    set("inadStatMultas", formatarBRL(r.multasCentavos || 0));
    set("inadStatTaxas", formatarBRL(r.taxasRfCentavos || 0));
    set("inadStatTotal", formatarBRL(r.totalGeralCentavos || 0));
    set("inadGeradoEm", dados.geradoEm ? `Atualizado em ${dados.geradoEm}` : "");

    /* Contadores das sub-abas */
    set("inadCountTabInad", String((dados.joiners || []).length));
    set("inadCountTabLotes", String((dados.lotes || []).length + (dados.cobrancasAdminAvulsas || []).length));
    set("inadCountTabExt", String((dados.extensoesAtivas || []).length));
    set("inadCountTabAvisos", String((dados.pendenciasSemData || []).length + (dados.inconsistencias || []).length));
  }

  function trocarSubAba(sub) {
    SoundFX.play("filter");
    subAbaAtual = sub;
    atualizarBotoesSubAba();
    if (sub === "historico") {
      carregarHistorico();
    } else {
      renderizarConteudoSubAba();
    }
  }

  function atualizarBotoesSubAba() {
    const subs = ["inadimplentes", "lotes", "extensoes", "avisos", "historico"];
    subs.forEach(s => {
      const btn = document.getElementById(`inad-sub-${s}`);
      if (!btn) return;
      const ativo = s === subAbaAtual;
      btn.className = ativo
        ? "text-xs font-bold px-3.5 py-1.5 rounded-full bg-soft-pink text-white shadow-soft-btn cursor-pointer inline-flex items-center gap-1.5"
        : "text-xs font-bold px-3.5 py-1.5 rounded-full bg-soft-bg text-soft-muted hover:bg-soft-pink-soft border border-soft-border cursor-pointer inline-flex items-center gap-1.5";
    });
    const barraFiltros = document.getElementById("inadBarraFiltros");
    if (barraFiltros) barraFiltros.classList.toggle("hidden", subAbaAtual !== "inadimplentes");
  }

  function atualizarSelectFiltroCegs() {
    const sel = document.getElementById("inadFiltroCeg");
    if (!sel || !dados) return;
    const nomesSet = new Set();
    (dados.joiners || []).forEach(j => (j.cegs || []).forEach(c => nomesSet.add(c.cegNome)));
    const nomes = Array.from(nomesSet).sort((a, b) => a.localeCompare(b, "pt-BR"));
    const atual = sel.value || "todas";
    sel.innerHTML = `<option value="todas">Todas as CEGs (${nomes.length})</option>` +
      nomes.map(n => `<option value="${escaparHtml(n)}">${escaparHtml(n)}</option>`).join("");
    if (nomes.includes(atual)) sel.value = atual;
    else { sel.value = "todas"; filtroCeg = "todas"; }
  }

  function renderizarTudo() {
    renderizarResumo();
    atualizarBotoesSubAba();
    renderizarConteudoSubAba();
  }

  /* ==========================================
     FILTROS E TABELA DE JOINERS INADIMPLENTES
     ========================================== */
  function setFiltroBusca(v) { filtroBusca = String(v || ""); renderizarConteudoSubAba(); }
  function setFiltroCeg(v) { filtroCeg = String(v || "todas"); renderizarConteudoSubAba(); }
  function setFiltroCategoria(v) { SoundFX.play("filter"); filtroCategoria = String(v || "todas"); renderizarConteudoSubAba(); }
  function setOrdenacao(v) { SoundFX.play("filter"); ordenacaoAtual = String(v || "maior_valor"); renderizarConteudoSubAba(); }

  function obterJoinersFiltrados() {
    if (!dados || !Array.isArray(dados.joiners)) return [];
    const termo = normTexto(filtroBusca);

    const lista = dados.joiners.filter(j => {
      if (termo) {
        const blob = normTexto(`${j.nome} @${j.handle}`);
        if (!blob.includes(termo)) return false;
      }
      if (filtroCeg !== "todas") {
        const temCeg = (j.cegs || []).some(c => c.cegNome === filtroCeg);
        if (!temCeg) return false;
      }
      if (filtroCategoria === "itens" && j.itensCentavos <= 0) return false;
      if (filtroCategoria === "fretes" && j.fretesCentavos <= 0) return false;
      if (filtroCategoria === "multas" && j.multasCentavos <= 0) return false;
      if (filtroCategoria === "taxas_rf" && j.taxasRfCentavos <= 0) return false;
      return true;
    });

    lista.sort((a, b) => {
      if (ordenacaoAtual === "maior_atraso") {
        if (b.maxDiasAtraso !== a.maxDiasAtraso) return b.maxDiasAtraso - a.maxDiasAtraso;
        return b.totalDevidoCentavos - a.totalDevidoCentavos;
      }
      if (b.totalDevidoCentavos !== a.totalDevidoCentavos) return b.totalDevidoCentavos - a.totalDevidoCentavos;
      return b.maxDiasAtraso - a.maxDiasAtraso;
    });

    return lista;
  }

  function renderizarConteudoSubAba() {
    const area = document.getElementById("inadConteudoPrincipal");
    if (!area || !dados) return;

    if (subAbaAtual === "inadimplentes") renderizarTabelaInadimplentes(area);
    else if (subAbaAtual === "lotes") renderizarSubAbaLotesECobrancas(area);
    else if (subAbaAtual === "extensoes") renderizarSubAbaExtensoes(area);
    else if (subAbaAtual === "avisos") renderizarSubAbaAvisos(area);
    else if (subAbaAtual === "historico") renderizarSubAbaHistorico(area);
  }

  function renderizarTabelaInadimplentes(area) {
    const lista = obterJoinersFiltrados();

    if (lista.length === 0) {
      area.innerHTML = `
        <div class="bg-white rounded-3xl border border-soft-border p-10 text-center space-y-2 shadow-card">
          <p class="font-display text-base font-semibold text-soft-ink">Nenhuma joiner inadimplente encontrada</p>
          <p class="text-xs text-soft-muted">Tudo em dia para os filtros selecionados!</p>
        </div>`;
      return;
    }

    const linhasDesktop = lista.map(j => {
      const chaveJs = j.chaveJoiner.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
      const handleTxt = j.handle ? `@${escaparHtml(j.handle)}` : `<span class="text-soft-yellow-deep">Sem @</span>`;
      return `
        <tr onclick="AdminInadimplencia.abrirDetalheJoiner('${chaveJs}')" class="inad-table-row border-b border-soft-divider last:border-b-0 cursor-pointer">
          <td class="px-4 py-3">
            <p class="font-bold text-soft-ink text-xs leading-snug">${escaparHtml(j.nome)}</p>
            <span class="text-[10px] font-bold inad-valor-multa">${j.maxDiasAtraso} ${j.maxDiasAtraso === 1 ? "dia" : "dias"} de atraso</span>
          </td>
          <td class="px-3 py-3 text-xs font-semibold text-soft-muted">${handleTxt}</td>
          <td class="px-3 py-3 text-center">
            <span class="inline-block text-[11px] font-bold bg-soft-blue-soft text-soft-blue-deep border border-soft-blue-border px-2.5 py-0.5 rounded-full tabular-nums">${j.qtdCegs}</span>
          </td>
          <td class="px-3 py-3 text-right text-xs font-semibold text-soft-ink tabular-nums">${formatarBRL(j.itensCentavos)}</td>
          <td class="px-3 py-3 text-right text-xs font-semibold text-soft-ink tabular-nums">${formatarBRL(j.fretesCentavos)}</td>
          <td class="px-3 py-3 text-right text-xs font-bold tabular-nums ${j.multasCentavos > 0 ? "inad-valor-multa" : "text-soft-faint"}">${formatarBRL(j.multasCentavos)}</td>
          <td class="px-3 py-3 text-right text-xs font-semibold text-soft-ink tabular-nums">${formatarBRL(j.taxasRfCentavos)}</td>
          <td class="px-4 py-3 text-right font-display text-sm font-semibold tabular-nums inad-valor-multa">${formatarBRL(j.totalDevidoCentavos)}</td>
        </tr>`;
    }).join("");

    const cardsMobile = lista.map(j => {
      const chaveJs = j.chaveJoiner.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
      const handleTxt = j.handle ? `@${escaparHtml(j.handle)}` : "Sem @";
      return `
        <button type="button" onclick="AdminInadimplencia.abrirDetalheJoiner('${chaveJs}')" class="w-full text-left bg-white rounded-2xl border border-soft-border p-4 shadow-card space-y-2.5 cursor-pointer">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="font-display text-sm font-semibold text-soft-ink truncate">${escaparHtml(j.nome)}</p>
              <p class="text-[11px] font-semibold text-soft-muted">${handleTxt} • ${j.qtdCegs} ${j.qtdCegs === 1 ? "CEG" : "CEGs"} • <span class="inad-valor-multa font-bold">${j.maxDiasAtraso}d atraso</span></p>
            </div>
            <span class="font-display text-base font-semibold inad-valor-multa tabular-nums shrink-0">${formatarBRL(j.totalDevidoCentavos)}</span>
          </div>
          <div class="grid grid-cols-2 gap-1.5 text-[11px] bg-soft-bg rounded-xl p-2.5 border border-soft-divider">
            <div class="flex justify-between"><span class="text-soft-muted">Itens:</span><strong class="text-soft-ink tabular-nums">${formatarBRL(j.itensCentavos)}</strong></div>
            <div class="flex justify-between"><span class="text-soft-muted">Fretes:</span><strong class="text-soft-ink tabular-nums">${formatarBRL(j.fretesCentavos)}</strong></div>
            <div class="flex justify-between"><span class="text-soft-muted">Multas:</span><strong class="inad-valor-multa tabular-nums">${formatarBRL(j.multasCentavos)}</strong></div>
            <div class="flex justify-between"><span class="text-soft-muted">Taxas RF:</span><strong class="text-soft-ink tabular-nums">${formatarBRL(j.taxasRfCentavos)}</strong></div>
          </div>
        </button>`;
    }).join("");

    area.innerHTML = `
      <div class="hidden md:block bg-white rounded-3xl border border-soft-border shadow-card overflow-hidden">
        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="bg-soft-blush/80 border-b border-soft-divider text-[11px] font-bold uppercase tracking-wider text-soft-muted">
                <th class="px-4 py-3">Joiner</th>
                <th class="px-3 py-3">@</th>
                <th class="px-3 py-3 text-center">CEGs</th>
                <th class="px-3 py-3 text-right">Itens</th>
                <th class="px-3 py-3 text-right">Fretes</th>
                <th class="px-3 py-3 text-right">Multas</th>
                <th class="px-3 py-3 text-right">Taxas RF</th>
                <th class="px-4 py-3 text-right">Total devido</th>
              </tr>
            </thead>
            <tbody>${linhasDesktop}</tbody>
          </table>
        </div>
      </div>
      <div class="md:hidden space-y-2.5">${cardsMobile}</div>`;
  }

  /* ==========================================
     MODAL: DETALHAMENTO INDIVIDUAL DA JOINER
     ========================================== */
  function abrirDetalheJoiner(chaveJoiner) {
    SoundFX.play("click");
    joinerDetalheChave = chaveJoiner;
    renderizarModalDetalheJoiner(chaveJoiner);
    abrirModalSuave("modalAdminDetalheInadimplencia");
  }

  function renderizarModalDetalheJoiner(chaveJoiner) {
    const j = (dados?.joiners || []).find(x => x.chaveJoiner === chaveJoiner);
    if (!j) return;

    document.getElementById("inadDetNome").textContent = j.nome;
    document.getElementById("inadDetMeta").textContent = `${j.handle ? "@" + j.handle : "Sem @"} • ${j.qtdCegs} ${j.qtdCegs === 1 ? "CEG com pendência" : "CEGs com pendências"} • Maior atraso: ${j.maxDiasAtraso} ${j.maxDiasAtraso === 1 ? "dia" : "dias"}`;
    document.getElementById("inadDetTotalTopo").textContent = formatarBRL(j.totalDevidoCentavos);

    const corpo = document.getElementById("inadDetCorpo");
    corpo.innerHTML = (j.cegs || []).map(ceg => {
      const badgeTipo = ceg.cegTipo === "inter"
        ? `<span class="text-[10px] font-bold text-soft-lilac-deep bg-soft-lilac-soft border border-soft-lilac-border px-2 py-0.5 rounded-full">Inter</span>`
        : `<span class="text-[10px] font-bold text-soft-blue-deep bg-soft-blue-soft border border-soft-blue-border px-2 py-0.5 rounded-full">Nacional</span>`;

      const cobrancasHtml = (ceg.cobrancas || []).map(c => {
        const ehAdmin = c.origem === "admin";
        const badgeOrigem = ehAdmin
          ? `<span class="text-[10px] font-bold text-soft-lilac-deep bg-soft-lilac-soft border border-soft-lilac-border px-2 py-0.5 rounded-full">Admin • ${escaparHtml(c.cobrancaId)}</span>`
          : `<span class="text-[10px] font-bold text-soft-muted bg-soft-bg border border-soft-border px-2 py-0.5 rounded-full">Planilha • ${escaparHtml(c.colunaTitulo)}</span>`;

        const payloadExt = encodeURIComponent(JSON.stringify({
          alvoTipo: c.origem,
          alvoId: c.cobrancaId,
          handle: j.handle,
          chaveJoiner: j.chaveJoiner,
          joinerNome: j.nome,
          cegTipo: ceg.cegTipo,
          cegNome: ceg.cegNome,
          categoria: c.categoria,
          descricao: c.item,
          vencimentoOriginalIso: c.vencimentoOriginalIso || "",
          extensao: c.extensao || null
        }));

        let notaExt = "";
        if (c.extensaoSuperadaPorLote && c.extensao) {
          notaExt = `<p class="text-[11px] font-semibold text-soft-blue-deep">Extensão anterior (${escaparHtml(c.extensao.novoLimiteTexto)}) superada pelo prazo mais favorável do lote (${escaparHtml(c.limiteEfetivoTexto)}).</p>`;
        } else if (c.extensao && c.extensao.expirada) {
          notaExt = `<p class="text-[11px] font-semibold text-soft-yellow-deep">Extensão concedida até ${escaparHtml(c.extensao.novoLimiteTexto)} expirou — multa contada a partir do novo limite.</p>`;
        }

        const acoesAdmin = ehAdmin ? `
          <button type="button" onclick="AdminInadimplencia.quitarCobrancaManual('${c.cobrancaId}')" class="text-[11px] font-bold bg-soft-mint-soft text-soft-mint-deep border border-soft-mint-border px-2.5 py-1 rounded-full cursor-pointer">Dar baixa</button>
          <button type="button" onclick="AdminInadimplencia.abrirModalEditarCobranca('${c.cobrancaId}')" class="text-[11px] font-bold bg-soft-blue-soft text-soft-blue-deep border border-soft-blue-border px-2.5 py-1 rounded-full cursor-pointer">Editar</button>
          <button type="button" onclick="AdminInadimplencia.cancelarCobrancaManual('${c.cobrancaId}')" class="text-[11px] font-bold bg-soft-pink-soft text-soft-pink-deep border border-soft-pink-border px-2.5 py-1 rounded-full cursor-pointer">Cancelar</button>
        ` : ``;

        return `
          <div class="bg-soft-bg/80 border border-soft-divider rounded-2xl p-3.5 space-y-2">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0 space-y-1">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="text-[10px] font-bold text-soft-pink-deep bg-soft-pink-soft border border-soft-pink-border px-2 py-0.5 rounded-full">${escaparHtml(c.categoriaLabel)}</span>
                  ${badgeOrigem}
                  ${c.tituloCaixa ? `<span class="text-[10px] font-bold text-soft-yellow-deep bg-soft-yellow-soft border border-soft-yellow-border px-2 py-0.5 rounded-full">${escaparHtml(c.tituloCaixa)}</span>` : ``}
                </div>
                <p class="text-xs font-bold text-soft-ink">${escaparHtml(c.item)}</p>
              </div>
              <div class="text-right shrink-0">
                <p class="font-display text-base font-semibold inad-valor-multa tabular-nums">${formatarBRL(c.valorAtualizadoCentavos)}</p>
                <p class="text-[11px] font-semibold text-soft-muted tabular-nums">
                  Original: ${formatarBRL(c.valorOriginalCentavos)} • Multa: <strong class="inad-valor-multa">${formatarBRL(c.multaCentavos)}</strong>
                </p>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-soft-muted">
              <span><strong>Prazo original:</strong> ${escaparHtml(c.prazoOriginalTexto || "—")}</span>
              <span><strong>Vencimento efetivo:</strong> ${escaparHtml(c.limiteEfetivoTexto || "—")}</span>
              <span class="font-bold inad-valor-multa">${c.diasAtraso} ${c.diasAtraso === 1 ? "dia" : "dias"} de atraso</span>
            </div>
            ${notaExt}
            ${c.observacao ? `<p class="text-[11px] text-soft-faint italic">Obs: ${escaparHtml(c.observacao)}</p>` : ``}

            <div class="pt-1.5 flex flex-wrap gap-1.5">
              <button type="button" onclick="AdminInadimplencia.abrirModalExtensao('${payloadExt}')" class="text-[11px] font-bold bg-soft-yellow-soft text-soft-yellow-deep border border-soft-yellow-border px-2.5 py-1 rounded-full cursor-pointer">
                Estender prazo
              </button>
              ${acoesAdmin}
            </div>
          </div>`;
      }).join("");

      return `
        <div class="bg-white rounded-3xl border border-soft-border p-4 sm:p-5 space-y-3 shadow-card">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-soft-divider">
            <div class="flex items-center gap-2 min-w-0">
              ${badgeTipo}
              <h4 class="font-display text-base font-semibold text-soft-ink truncate">${escaparHtml(ceg.cegNome)}</h4>
            </div>
            <span class="font-display text-base font-semibold inad-valor-multa tabular-nums">${formatarBRL(ceg.totalCegCentavos)}</span>
          </div>

          <div class="space-y-2.5">${cobrancasHtml}</div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-soft-divider text-[11px]">
            <div class="bg-soft-bg rounded-xl px-3 py-2 border border-soft-divider">
              <span class="text-soft-faint block">Itens</span>
              <strong class="text-soft-ink tabular-nums">${formatarBRL(ceg.itensCentavos)}</strong>
            </div>
            <div class="bg-soft-bg rounded-xl px-3 py-2 border border-soft-divider">
              <span class="text-soft-faint block">Fretes</span>
              <strong class="text-soft-ink tabular-nums">${formatarBRL(ceg.fretesCentavos)}</strong>
            </div>
            <div class="bg-soft-bg rounded-xl px-3 py-2 border border-soft-divider">
              <span class="text-soft-faint block">Multas</span>
              <strong class="${ceg.multasCentavos > 0 ? "inad-valor-multa" : "text-soft-ink"} tabular-nums">${formatarBRL(ceg.multasCentavos)}</strong>
            </div>
            <div class="bg-soft-bg rounded-xl px-3 py-2 border border-soft-divider">
              <span class="text-soft-faint block">Taxas da RF</span>
              <strong class="text-soft-ink tabular-nums">${formatarBRL(ceg.taxasRfCentavos)}</strong>
            </div>
          </div>
        </div>`;
    }).join("");

    document.getElementById("inadDetRodapeResumo").innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-soft-muted">
          <span>Itens: <strong class="text-soft-ink tabular-nums">${formatarBRL(j.itensCentavos)}</strong></span>
          <span>Fretes: <strong class="text-soft-ink tabular-nums">${formatarBRL(j.fretesCentavos)}</strong></span>
          <span>Multas: <strong class="inad-valor-multa tabular-nums">${formatarBRL(j.multasCentavos)}</strong></span>
          <span>Taxas RF: <strong class="text-soft-ink tabular-nums">${formatarBRL(j.taxasRfCentavos)}</strong></span>
        </div>
        <div class="text-right">
          <span class="text-[11px] font-bold uppercase tracking-wider text-soft-muted mr-2">Total consolidado</span>
          <span class="font-display text-xl font-semibold inad-valor-multa tabular-nums">${formatarBRL(j.totalDevidoCentavos)}</span>
        </div>
      </div>`;
  }

  /* ==========================================
     SUB-ABA: LOTES E COBRANÇAS DO ADMIN
     ========================================== */
  function badgeStatusManual(st) {
    const m = {
      "Ativo": "bg-soft-yellow-soft text-soft-yellow-deep border-soft-yellow-border",
      "Pago": "bg-soft-mint-soft text-soft-mint-deep border-soft-mint-border",
      "Quitado": "bg-soft-mint-soft text-soft-mint-deep border-soft-mint-border",
      "Cancelado": "bg-soft-bg text-soft-muted border-soft-border",
      "Cancelado parcialmente": "bg-soft-pink-soft text-soft-pink-deep border-soft-pink-border"
    };
    return `<span class="text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${m[st] || m["Ativo"]}">${escaparHtml(st)}</span>`;
  }

  function renderizarSubAbaLotesECobrancas(area) {
    const lotes = dados.lotes || [];
    const avulsas = dados.cobrancasAdminAvulsas || [];

    if (lotes.length === 0 && avulsas.length === 0) {
      area.innerHTML = `
        <div class="bg-white rounded-3xl border border-soft-border p-10 text-center space-y-3 shadow-card">
          <p class="font-display text-base font-semibold text-soft-ink">Nenhuma cobrança manual ou lote cadastrado</p>
          <p class="text-xs text-soft-muted">Use o botão <strong>+ Nova Cobrança / Lote</strong> acima para lançar fretes compartilhados, taxas por caixa ou cobranças avulsas.</p>
        </div>`;
      return;
    }

    const lotesHtml = lotes.map(l => {
      const parcelasHtml = (l.parcelas || []).map(p => {
        const isAtivo = p.status === "Ativo";
        const isPago = p.status === "Pago";
        const payloadExt = encodeURIComponent(JSON.stringify({
          alvoTipo: "admin",
          alvoId: p.id,
          handle: p.handle,
          chaveJoiner: p.chaveJoiner,
          joinerNome: p.joinerNome,
          cegTipo: p.cegTipo,
          cegNome: p.cegNome,
          categoria: p.categoria,
          descricao: p.descricao,
          vencimentoOriginalIso: p.vencimentoIso || "",
          extensao: p.extensao || null
        }));

        return `
          <div class="flex flex-wrap items-center justify-between gap-2 bg-soft-bg/80 border border-soft-divider rounded-2xl px-3.5 py-2.5 text-xs">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <strong class="text-soft-ink">${escaparHtml(p.joinerNome)}</strong>
                ${p.handle ? `<span class="text-soft-muted">@${escaparHtml(p.handle)}</span>` : ``}
                ${badgeStatusManual(p.status)}
                ${p.extensaoAtiva ? `<span class="text-[10px] font-bold bg-soft-blue-soft text-soft-blue-deep border border-soft-blue-border px-2 py-0.5 rounded-full">Estendido até ${escaparHtml(p.limiteEfetivoTexto)}</span>` : ``}
              </div>
              <p class="text-[11px] text-soft-faint mt-0.5">
                ID: ${escaparHtml(p.id)}
                ${isPago && p.pagoEm ? ` • Quitado em ${escaparHtml(p.pagoEm)} (${escaparHtml(p.pagoPor)})` : ``}
                ${p.status === "Cancelado" && p.canceladoEm ? ` • Cancelado em ${escaparHtml(p.canceladoEm)} (${escaparHtml(p.canceladoPor)})` : ``}
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <div class="text-right tabular-nums">
                <span class="font-display font-semibold ${isAtivo && p.multaCentavos > 0 ? "inad-valor-multa" : "text-soft-ink"}">${formatarBRL(isAtivo ? p.valorAtualizadoCentavos : p.valorOriginalCentavos)}</span>
                ${isAtivo && p.multaCentavos > 0 ? `<span class="block text-[10px] text-soft-muted">Orig: ${formatarBRL(p.valorOriginalCentavos)} + Multa: <strong class="inad-valor-multa">${formatarBRL(p.multaCentavos)}</strong></span>` : ``}
              </div>
              ${isAtivo ? `
                <button type="button" onclick="AdminInadimplencia.quitarCobrancaManual('${p.id}')" class="text-[10px] font-bold bg-soft-mint-soft text-soft-mint-deep border border-soft-mint-border px-2.5 py-1 rounded-full cursor-pointer">Quitar</button>
                <button type="button" onclick="AdminInadimplencia.abrirModalExtensao('${payloadExt}')" class="text-[10px] font-bold bg-soft-yellow-soft text-soft-yellow-deep border border-soft-yellow-border px-2.5 py-1 rounded-full cursor-pointer">Estender</button>
                <button type="button" onclick="AdminInadimplencia.cancelarCobrancaManual('${p.id}')" class="text-[10px] font-bold bg-soft-pink-soft text-soft-pink-deep border border-soft-pink-border px-2.5 py-1 rounded-full cursor-pointer">Cancelar</button>
              ` : ``}
            </div>
          </div>`;
      }).join("");

      return `
        <details class="bg-white rounded-3xl border border-soft-border shadow-card overflow-hidden">
          <summary class="p-4 sm:p-5 cursor-pointer select-none flex flex-wrap items-start justify-between gap-3">
            <div class="space-y-1 min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="font-display text-xs font-semibold text-soft-lilac-deep bg-soft-lilac-soft border border-soft-lilac-border px-2.5 py-0.5 rounded-full">${escaparHtml(l.loteId)}</span>
                <span class="text-[10px] font-bold bg-soft-blue-soft text-soft-blue-deep border border-soft-blue-border px-2 py-0.5 rounded-full">${escaparHtml(rotuloCategoria(l.categoria))}</span>
                ${badgeStatusManual(l.status)}
              </div>
              <h4 class="font-display text-base font-semibold text-soft-ink">${escaparHtml(l.tituloCaixa)} <span class="text-xs font-semibold text-soft-muted">• ${escaparHtml(l.cegNome)}</span></h4>
              <p class="text-[11px] text-soft-muted">
                Vencimento: <strong class="text-soft-ink">${escaparHtml(l.vencimentoTexto)}</strong> •
                Pagas: <strong class="text-soft-mint-deep">${l.qtdPagas}</strong> •
                Abertas: <strong class="text-soft-yellow-deep">${l.qtdAtivas}</strong> •
                Canceladas: <strong>${l.qtdCanceladas}</strong>
              </p>
            </div>
            <div class="text-right shrink-0">
              <p class="font-display text-base font-semibold text-soft-ink tabular-nums">${formatarBRL(l.valorTotalVigenteCentavos)}</p>
              <p class="text-[10px] font-semibold text-soft-faint">Clique para ver participantes</p>
            </div>
          </summary>

          <div class="px-4 sm:px-5 pb-5 pt-3 border-t border-soft-divider space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <p class="text-[11px] text-soft-muted">Criado por <strong>${escaparHtml(l.criadoPor)}</strong> em ${escaparHtml(l.criadoEm)}${l.observacao ? ` • Obs: ${escaparHtml(l.observacao)}` : ""}</p>
              <div class="flex flex-wrap gap-1.5">
                ${l.podeEditar ? `
                  <button type="button" onclick="AdminInadimplencia.abrirModalEditarLote('${l.loteId}')" class="text-xs font-bold bg-soft-blue-soft text-soft-blue-deep border border-soft-blue-border px-3 py-1.5 rounded-full cursor-pointer">Editar lote</button>
                  <button type="button" onclick="AdminInadimplencia.cancelarLote('${l.loteId}')" class="text-xs font-bold bg-soft-pink-soft text-soft-pink-deep border border-soft-pink-border px-3 py-1.5 rounded-full cursor-pointer">Cancelar parcelas abertas</button>
                ` : `<span class="text-[11px] font-semibold text-soft-faint bg-soft-bg border border-soft-border px-3 py-1 rounded-full">Modo somente consulta (sem parcelas abertas)</span>`}
              </div>
            </div>
            <div class="space-y-2">${parcelasHtml}</div>
          </div>
        </details>`;
    }).join("");

    const avulsasHtml = avulsas.map(c => {
      const isAtivo = c.status === "Ativo";
      const payloadExt = encodeURIComponent(JSON.stringify({
        alvoTipo: "admin",
        alvoId: c.id,
        handle: c.handle,
        chaveJoiner: c.chaveJoiner,
        joinerNome: c.joinerNome,
        cegTipo: c.cegTipo,
        cegNome: c.cegNome,
        categoria: c.categoria,
        descricao: c.descricao,
        vencimentoOriginalIso: c.vencimentoIso || "",
        extensao: c.extensao || null
      }));

      return `
        <div class="bg-white rounded-2xl border border-soft-border p-4 shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="space-y-1 min-w-0">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-[10px] font-bold text-soft-pink-deep bg-soft-pink-soft border border-soft-pink-border px-2 py-0.5 rounded-full">${escaparHtml(c.id)}</span>
              <span class="text-[10px] font-bold text-soft-blue-deep bg-soft-blue-soft border border-soft-blue-border px-2 py-0.5 rounded-full">${escaparHtml(rotuloCategoria(c.categoria))}</span>
              ${badgeStatusManual(c.status)}
            </div>
            <p class="text-xs font-bold text-soft-ink">${escaparHtml(c.joinerNome)} ${c.handle ? `<span class="text-soft-muted font-semibold">@${escaparHtml(c.handle)}</span>` : ""} • ${escaparHtml(c.cegNome)}</p>
            <p class="text-xs text-soft-muted">${escaparHtml(c.descricao)} • Vencimento: <strong>${escaparHtml(c.limiteEfetivoTexto || c.prazoTexto)}</strong></p>
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <div class="text-right tabular-nums mr-1">
              <p class="font-display text-base font-semibold ${isAtivo && c.multaCentavos > 0 ? "inad-valor-multa" : "text-soft-ink"}">${formatarBRL(isAtivo ? c.valorAtualizadoCentavos : c.valorOriginalCentavos)}</p>
              ${isAtivo && c.multaCentavos > 0 ? `<p class="text-[10px] text-soft-muted">Orig: ${formatarBRL(c.valorOriginalCentavos)} + Multa: <strong class="inad-valor-multa">${formatarBRL(c.multaCentavos)}</strong></p>` : ``}
            </div>
            ${isAtivo ? `
              <button type="button" onclick="AdminInadimplencia.quitarCobrancaManual('${c.id}')" class="text-[11px] font-bold bg-soft-mint-soft text-soft-mint-deep border border-soft-mint-border px-2.5 py-1 rounded-full cursor-pointer">Quitar</button>
              <button type="button" onclick="AdminInadimplencia.abrirModalEditarCobranca('${c.id}')" class="text-[11px] font-bold bg-soft-blue-soft text-soft-blue-deep border border-soft-blue-border px-2.5 py-1 rounded-full cursor-pointer">Editar</button>
              <button type="button" onclick="AdminInadimplencia.abrirModalExtensao('${payloadExt}')" class="text-[11px] font-bold bg-soft-yellow-soft text-soft-yellow-deep border border-soft-yellow-border px-2.5 py-1 rounded-full cursor-pointer">Estender</button>
              <button type="button" onclick="AdminInadimplencia.cancelarCobrancaManual('${c.id}')" class="text-[11px] font-bold bg-soft-pink-soft text-soft-pink-deep border border-soft-pink-border px-2.5 py-1 rounded-full cursor-pointer">Cancelar</button>
            ` : ``}
          </div>
        </div>`;
    }).join("");

    area.innerHTML = `
      <div class="space-y-4">
        ${lotes.length > 0 ? `<div class="space-y-3"><h4 class="font-display text-sm font-semibold text-soft-ink px-1">Lotes / Caixas Compartilhadas (${lotes.length})</h4>${lotesHtml}</div>` : ``}
        ${avulsas.length > 0 ? `<div class="space-y-2.5"><h4 class="font-display text-sm font-semibold text-soft-ink px-1">Cobranças Individuais do Admin (${avulsas.length})</h4>${avulsasHtml}</div>` : ``}
      </div>`;
  }

  /* ==========================================
     SUB-ABA: EXTENSÕES ATIVAS
     ========================================== */
  function renderizarSubAbaExtensoes(area) {
    const exts = dados.extensoesAtivas || [];
    if (exts.length === 0) {
      area.innerHTML = `<div class="bg-white rounded-3xl border border-soft-border p-10 text-center text-xs font-semibold text-soft-muted shadow-card">Nenhuma extensão de prazo vigente no momento.</div>`;
      return;
    }

    area.innerHTML = `<div class="space-y-2.5">${exts.map(e => `
      <div class="bg-white rounded-2xl border border-soft-blue-border p-4 shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="space-y-1 min-w-0">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-[10px] font-bold bg-soft-blue-soft text-soft-blue-deep border border-soft-blue-border px-2 py-0.5 rounded-full">${escaparHtml(e.extensaoId)}</span>
            <span class="text-[10px] font-bold bg-soft-bg text-soft-muted border border-soft-border px-2 py-0.5 rounded-full">${e.alvoTipo === "admin" ? "Cobrança Admin" : "Planilha"}</span>
            <span class="text-[10px] font-bold bg-soft-yellow-soft text-soft-yellow-deep border border-soft-yellow-border px-2 py-0.5 rounded-full">Até ${escaparHtml(e.novoLimiteTexto)}</span>
          </div>
          <p class="text-xs font-bold text-soft-ink">${escaparHtml(e.joinerNome)} ${e.handle ? `@${escaparHtml(e.handle)}` : ""} • ${escaparHtml(e.cegNome)}</p>
          <p class="text-xs text-soft-muted">${escaparHtml(e.descricao)} (${formatarBRL(e.valorOriginalCentavos)}) • Original: ${escaparHtml(e.vencimentoOriginalTexto || "—")}</p>
          ${e.observacao ? `<p class="text-[11px] text-soft-faint italic">Obs: ${escaparHtml(e.observacao)} • Por ${escaparHtml(e.concedidoPor)}</p>` : ``}
        </div>
        <button type="button" onclick="AdminInadimplencia.revogarExtensao('${e.extensaoId}')" class="self-start sm:self-center text-xs font-bold bg-soft-pink-soft text-soft-pink-deep border border-soft-pink-border px-3.5 py-1.5 rounded-full cursor-pointer shrink-0">
          Revogar
        </button>
      </div>`).join("")}</div>`;
  }

  /* ==========================================
     SUB-ABA: PENDÊNCIAS SEM DATA, PRAZOS EM LOTE & INCONSISTÊNCIAS
     ========================================== */
  function montarHtmlListaSemData(filtradas, totalSemData) {
    if (filtradas.length === 0) {
      return totalSemData > 0
        ? `<div class="bg-white border border-soft-border rounded-2xl p-6 text-center text-xs font-semibold text-soft-muted">Nenhuma pendência sem data corresponde ao filtro atual.</div>`
        : ``;
    }
    return filtradas.map(sd => {
      const checked = avisoSelecionadosIds.has(sd.cobrancaId);
      const idEsc = String(sd.cobrancaId || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
      return `
        <label class="flex items-start justify-between gap-3 bg-white border rounded-2xl p-3.5 text-xs cursor-pointer transition-colors ${checked ? "border-soft-pink bg-soft-blush/40" : "border-soft-border hover:border-soft-pink-border"}">
          <div class="flex items-start gap-2.5 min-w-0">
            <input type="checkbox" ${checked ? "checked" : ""} onchange="AdminInadimplencia.alternarSelecaoAviso('${idEsc}')" class="mt-0.5 w-4 h-4 accent-[#F27BA0] rounded cursor-pointer shrink-0">
            <div class="min-w-0 space-y-0.5">
              <p class="font-bold text-soft-ink">${escaparHtml(sd.joinerNome)} ${sd.handle ? `<span class="text-soft-muted">@${escaparHtml(sd.handle)}</span>` : ""} • ${escaparHtml(sd.cegNome)}</p>
              <p class="text-[11px] text-soft-muted">${escaparHtml(rotuloCategoria(sd.categoria))} (${escaparHtml(sd.colunaTitulo)}) — ${escaparHtml(sd.item)}</p>
              <p class="text-[11px] font-semibold text-soft-yellow-deep">${escaparHtml(sd.motivo)}</p>
            </div>
          </div>
          <span class="font-display text-sm font-semibold text-soft-ink tabular-nums shrink-0">${formatarBRL(sd.valorOriginalCentavos)}</span>
        </label>`;
    }).join("");
  }

  function setAvisoBusca(v) {
    avisoBusca = String(v || "");
    const listaEl = document.getElementById("inadAvisoListaSemData");
    const btnSelVis = document.getElementById("inadAvisoBtnSelVisiveis");
    if (!listaEl) {
      renderizarConteudoSubAba();
      return;
    }
    const todasSemData = (dados && Array.isArray(dados.pendenciasSemData)) ? dados.pendenciasSemData : [];
    const filtradas = obterPendenciasSemDataFiltradas();
    listaEl.innerHTML = montarHtmlListaSemData(filtradas, todasSemData.length);
    if (btnSelVis) btnSelVis.textContent = `Selecionar visíveis (${filtradas.length})`;
  }

  function setAvisoCeg(v) { SoundFX.play("filter"); avisoCeg = String(v || "todas"); renderizarConteudoSubAba(); }
  function setAvisoCategoria(v) { SoundFX.play("filter"); avisoCategoria = String(v || "todas"); renderizarConteudoSubAba(); }

  function obterPendenciasSemDataFiltradas() {
    const lista = (dados && Array.isArray(dados.pendenciasSemData)) ? dados.pendenciasSemData : [];
    const termo = normTexto(avisoBusca);

    return lista.filter(sd => {
      if (avisoCeg !== "todas" && sd.cegNome !== avisoCeg) return false;
      if (avisoCategoria !== "todas" && sd.categoria !== avisoCategoria) return false;
      if (termo) {
        const valorFmt = formatarBRL(sd.valorOriginalCentavos || 0);
        const blob = normTexto(`${sd.joinerNome} @${sd.handle} ${sd.cegNome} ${sd.item} ${sd.colunaTitulo} ${valorFmt} ${centavosParaInput(sd.valorOriginalCentavos)}`);
        if (!blob.includes(termo)) return false;
      }
      return true;
    });
  }

  function alternarSelecaoAviso(cobId) {
    if (!cobId) return;
    if (avisoSelecionadosIds.has(cobId)) avisoSelecionadosIds.delete(cobId);
    else avisoSelecionadosIds.add(cobId);
    renderizarConteudoSubAba();
  }

  function selecionarVisiveisAvisos(marcar) {
    SoundFX.play("filter");
    const visiveis = obterPendenciasSemDataFiltradas();
    visiveis.forEach(sd => {
      if (marcar) avisoSelecionadosIds.add(sd.cobrancaId);
      else avisoSelecionadosIds.delete(sd.cobrancaId);
    });
    renderizarConteudoSubAba();
  }

  function abrirModalPrazoLoteSelecionados() {
    const todasSemData = (dados && Array.isArray(dados.pendenciasSemData)) ? dados.pendenciasSemData : [];
    const selecionadas = todasSemData.filter(sd => avisoSelecionadosIds.has(sd.cobrancaId));
    if (selecionadas.length === 0) {
      mostrarToast("Marque pelo menos uma cobrança para definir o prazo.", "aviso");
      return;
    }

    SoundFX.play("click");
    prazoLoteEdicaoItem = null;
    prazoLoteItensAlvo = selecionadas.map(sd => ({
      cobrancaId: sd.cobrancaId,
      handle: sd.handle || "",
      chaveJoiner: sd.chaveJoiner || "",
      joinerNome: sd.joinerNome || "",
      cegTipo: sd.cegTipo || "nacional",
      cegNome: sd.cegNome || "",
      categoria: sd.categoria || "item",
      item: sd.item || "",
      colunaTitulo: sd.colunaTitulo || ""
    }));

    const somaOrig = selecionadas.reduce((acc, sd) => acc + (Number(sd.valorOriginalCentavos) || 0), 0);
    const cegsUnicas = Array.from(new Set(selecionadas.map(sd => sd.cegNome)));

    document.getElementById("inadPrazoLoteTitulo").textContent = "Definir Prazo em Lote";
    document.getElementById("inadPrazoLoteSub").textContent = "Vincula o vencimento diretamente às cobranças selecionadas (sem duplicar).";
    document.getElementById("inadPrazoLoteResumo").innerHTML = `
      <p><strong class="text-soft-ink">Selecionadas:</strong> ${selecionadas.length} ${selecionadas.length === 1 ? "cobrança" : "cobranças"} (${formatarBRL(somaOrig)} somados)</p>
      <p><strong class="text-soft-ink">CEGs:</strong> ${escaparHtml(cegsUnicas.slice(0, 3).join(", "))}${cegsUnicas.length > 3 ? ` +${cegsUnicas.length - 3}` : ""}</p>`;
    document.getElementById("inadPrazoLoteCaixa").value = "";
    document.getElementById("inadPrazoLoteData").value = hojeInputSP();
    document.getElementById("inadPrazoLoteHora").value = "19:00";
    document.getElementById("inadPrazoLoteObs").value = "";
    document.getElementById("inadPrazoLoteErro").classList.add("hidden");
    document.getElementById("btnInadPrazoLoteSalvar").textContent = "Salvar prazos";

    abrirModalSuave("modalAdminDefinirPrazoLote");
  }

  function abrirModalEditarPrazoPlanilha(prazoId) {
    const p = (dados?.prazosPlanilhaAtivos || []).find(x => x.prazoId === prazoId);
    if (!p) return;

    SoundFX.play("click");
    prazoLoteEdicaoItem = p;
    prazoLoteItensAlvo = [{
      cobrancaId: p.cobrancaId,
      handle: p.handle || "",
      chaveJoiner: p.chaveJoiner || "",
      joinerNome: p.joinerNome || "",
      cegTipo: p.cegTipo || "nacional",
      cegNome: p.cegNome || "",
      categoria: p.categoria || "item",
      item: p.item || "",
      colunaTitulo: p.colunaTitulo || ""
    }];

    document.getElementById("inadPrazoLoteTitulo").textContent = "Editar Prazo da Cobrança";
    document.getElementById("inadPrazoLoteSub").textContent = "Atualiza a identificação da caixa ou a data limite sem alterar a planilha.";
    document.getElementById("inadPrazoLoteResumo").innerHTML = `
      <p><strong class="text-soft-ink">Joiner:</strong> ${escaparHtml(p.joinerNome)} ${p.handle ? `(@${escaparHtml(p.handle)})` : ""}</p>
      <p><strong class="text-soft-ink">CEG &amp; Item:</strong> ${escaparHtml(p.cegNome)} • ${escaparHtml(p.item)} (${formatarBRL(p.valorOriginalCentavos)})</p>`;
    document.getElementById("inadPrazoLoteCaixa").value = p.rotuloCaixa || "";
    document.getElementById("inadPrazoLoteData").value = isoParaDataInput(p.vencimentoIso) || hojeInputSP();
    document.getElementById("inadPrazoLoteHora").value = isoParaHoraInput(p.vencimentoIso) || "19:00";
    document.getElementById("inadPrazoLoteObs").value = p.observacao || "";
    document.getElementById("inadPrazoLoteErro").classList.add("hidden");
    document.getElementById("btnInadPrazoLoteSalvar").textContent = "Salvar alteração";

    abrirModalSuave("modalAdminDefinirPrazoLote");
  }

  async function salvarPrazosPlanilhaLote(evt) {
    if (evt) evt.preventDefault();
    if (!prazoLoteItensAlvo || prazoLoteItensAlvo.length === 0) return;

    const rotuloCaixa = (document.getElementById("inadPrazoLoteCaixa").value || "").trim();
    const vencimentoData = document.getElementById("inadPrazoLoteData").value;
    const vencimentoHora = document.getElementById("inadPrazoLoteHora").value || "19:00";
    const observacao = (document.getElementById("inadPrazoLoteObs").value || "").trim();
    const btn = document.getElementById("btnInadPrazoLoteSalvar");
    const errEl = document.getElementById("inadPrazoLoteErro");
    errEl.classList.add("hidden");

    btn.disabled = true;
    btn.textContent = "Salvando...";
    try {
      const res = await apiHub("adminSalvarPrazosPlanilhaLote", {
        itens: prazoLoteItensAlvo,
        rotuloCaixa,
        vencimentoData,
        vencimentoHora,
        observacao
      });
      if (!res.sucesso) throw new Error(res.erro || "Erro ao salvar prazos.");

      prazoLoteItensAlvo.forEach(it => avisoSelecionadosIds.delete(it.cobrancaId));
      prazoLoteItensAlvo = [];
      prazoLoteEdicaoItem = null;

      SoundFX.play("success");
      fecharModalSuave("modalAdminDefinirPrazoLote");
      mostrarToast(`Prazo definido para ${res.qtdSalvos} ${res.qtdSalvos === 1 ? "cobrança" : "cobranças"}!`, "sucesso");
      atualizarDadosERenderizar(res.relatorio);
    } catch (err) {
      SoundFX.play("error");
      errEl.textContent = err.message;
      errEl.classList.remove("hidden");
    } finally {
      btn.disabled = false;
      btn.textContent = "Salvar prazos";
    }
  }

  function removerPrazoPlanilha(prazoId) {
    const p = (dados?.prazosPlanilhaAtivos || []).find(x => x.prazoId === prazoId);
    AdminPanel.pedirConfirmacao({
      titulo: "Remover prazo personalizado?",
      mensagem: `A cobrança${p ? ` de ${p.joinerNome} (${p.cegNome} — ${p.item})` : ""} voltará a depender do prazo do cabeçalho da planilha (o histórico permanece salvo).`,
      textoBotao: "Remover prazo",
      perigoso: true,
      onConfirm: async () => {
        try {
          const res = await apiHub("adminRemoverPrazoPlanilha", { prazoId });
          if (!res.sucesso) throw new Error(res.erro || "Erro ao remover prazo.");
          SoundFX.play("click");
          mostrarToast("Prazo personalizado removido.", "aviso");
          atualizarDadosERenderizar(res.relatorio);
        } catch (err) {
          mostrarToast("Erro: " + err.message, "erro");
        }
      }
    });
  }

  function renderizarSubAbaAvisos(area) {
    const todasSemData = dados.pendenciasSemData || [];
    const prazosAtivos = dados.prazosPlanilhaAtivos || [];
    const incon = dados.inconsistencias || [];

    const cegsSemData = Array.from(new Set(todasSemData.map(sd => sd.cegNome))).sort((a, b) => a.localeCompare(b, "pt-BR"));
    const filtradas = obterPendenciasSemDataFiltradas();
    const qtdSel = avisoSelecionadosIds.size;

    const barraLoteSemData = todasSemData.length > 0 ? `
      <div class="bg-white rounded-3xl border border-soft-border p-3.5 shadow-card space-y-2.5">
        <div class="flex flex-col sm:flex-row gap-2">
          <input type="text" value="${escaparHtml(avisoBusca)}" oninput="AdminInadimplencia.setAvisoBusca(this.value)" placeholder="Buscar por nome, @, item ou valor (ex: 50,00)..." class="flex-1 rounded-full border border-soft-border bg-soft-bg px-3.5 py-1.5 text-xs font-semibold text-soft-ink">
          <select onchange="AdminInadimplencia.setAvisoCeg(this.value)" class="rounded-full border border-soft-border bg-soft-bg px-3 py-1.5 text-xs font-bold text-soft-ink">
            <option value="todas" ${avisoCeg === "todas" ? "selected" : ""}>Todas as CEGs (${cegsSemData.length})</option>
            ${cegsSemData.map(n => `<option value="${escaparHtml(n)}" ${avisoCeg === n ? "selected" : ""}>${escaparHtml(n)}</option>`).join("")}
          </select>
          <select onchange="AdminInadimplencia.setAvisoCategoria(this.value)" class="rounded-full border border-soft-border bg-soft-bg px-3 py-1.5 text-xs font-bold text-soft-ink">
            <option value="todas" ${avisoCategoria === "todas" ? "selected" : ""}>Todas categorias</option>
            <option value="item" ${avisoCategoria === "item" ? "selected" : ""}>Itens</option>
            <option value="frete_nacional" ${avisoCategoria === "frete_nacional" ? "selected" : ""}>Frete Nacional</option>
            <option value="frete_inter" ${avisoCategoria === "frete_inter" ? "selected" : ""}>Frete Inter</option>
            <option value="taxa_rf" ${avisoCategoria === "taxa_rf" ? "selected" : ""}>Taxa da RF</option>
          </select>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-soft-divider">
          <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
            <button type="button" id="inadAvisoBtnSelVisiveis" onclick="AdminInadimplencia.selecionarVisiveisAvisos(true)" class="font-bold text-soft-blue-deep bg-soft-blue-soft border border-soft-blue-border px-2.5 py-1 rounded-full cursor-pointer">
              Selecionar visíveis (${filtradas.length})
            </button>
            <button type="button" onclick="AdminInadimplencia.selecionarVisiveisAvisos(false)" class="font-bold text-soft-muted bg-soft-bg border border-soft-border px-2.5 py-1 rounded-full cursor-pointer">
              Limpar seleção
            </button>
            <span class="text-soft-faint font-semibold ml-1">${qtdSel} ${qtdSel === 1 ? "selecionada" : "selecionadas"}</span>
          </div>

          <button
            type="button"
            data-ripple
            onclick="AdminInadimplencia.abrirModalPrazoLoteSelecionados()"
            ${qtdSel === 0 ? "disabled" : ""}
            class="btn-interactive btn-sheen bg-soft-pink hover:bg-soft-pink-hover text-white text-xs font-bold px-4 py-1.5 rounded-full shadow-soft-btn disabled:opacity-40 disabled:pointer-events-none cursor-pointer">
            Definir prazo (${qtdSel})
          </button>
        </div>
      </div>` : ``;

    const semDataHtml = montarHtmlListaSemData(filtradas, todasSemData.length);

    const prazosAtivosHtml = prazosAtivos.length > 0 ? `
      <div class="space-y-2 pt-2">
        <h4 class="font-display text-sm font-semibold text-soft-blue-deep px-1">Prazos personalizados em vigor — Planilhas (${prazosAtivos.length})</h4>
        <div class="space-y-2">${prazosAtivos.map(p => `
          <div class="bg-white border border-soft-blue-border rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs shadow-card">
            <div class="min-w-0 space-y-0.5">
              <div class="flex flex-wrap items-center gap-1.5">
                ${p.rotuloCaixa ? `<span class="text-[10px] font-bold bg-soft-lilac-soft text-soft-lilac-deep border border-soft-lilac-border px-2 py-0.5 rounded-full">${escaparHtml(p.rotuloCaixa)}</span>` : ``}
                <span class="text-[10px] font-bold bg-soft-blue-soft text-soft-blue-deep border border-soft-blue-border px-2 py-0.5 rounded-full">Venc: ${escaparHtml(p.vencimentoTexto)}</span>
                ${p.vencida ? `<span class="text-[10px] font-bold inad-badge-multa border px-2 py-0.5 rounded-full">${p.diasAtraso}d atraso</span>` : `<span class="text-[10px] font-bold bg-soft-mint-soft text-soft-mint-deep border border-soft-mint-border px-2 py-0.5 rounded-full">No prazo</span>`}
              </div>
              <p class="font-bold text-soft-ink">${escaparHtml(p.joinerNome)} ${p.handle ? `<span class="text-soft-muted">@${escaparHtml(p.handle)}</span>` : ""} • ${escaparHtml(p.cegNome)}</p>
              <p class="text-[11px] text-soft-muted">${escaparHtml(rotuloCategoria(p.categoria))} (${escaparHtml(p.colunaTitulo)}) — ${escaparHtml(p.item)} • <strong class="text-soft-ink tabular-nums">${formatarBRL(p.valorOriginalCentavos)}</strong></p>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" onclick="AdminInadimplencia.abrirModalEditarPrazoPlanilha('${p.prazoId}')" class="text-[11px] font-bold bg-soft-blue-soft text-soft-blue-deep border border-soft-blue-border px-2.5 py-1 rounded-full cursor-pointer">Editar</button>
              <button type="button" onclick="AdminInadimplencia.removerPrazoPlanilha('${p.prazoId}')" class="text-[11px] font-bold bg-soft-pink-soft text-soft-pink-deep border border-soft-pink-border px-2.5 py-1 rounded-full cursor-pointer">Remover</button>
            </div>
          </div>`).join("")}</div>
      </div>` : ``;

    const inconHtml = incon.map(inc => `
      <div class="bg-soft-pink-soft/60 border border-soft-pink-border rounded-2xl p-3.5 text-xs space-y-0.5">
        <p class="font-bold text-soft-pink-deep">${escaparHtml(inc.cegNome || "Planilha")} ${inc.rowIndex ? `(Linha #${inc.rowIndex})` : ""}</p>
        <p class="text-soft-ink font-semibold">${escaparHtml(inc.motivo)}</p>
        ${inc.joinerNome ? `<p class="text-[11px] text-soft-muted">Joiner: ${escaparHtml(inc.joinerNome)} ${inc.item ? `• Item: ${escaparHtml(inc.item)}` : ""} ${inc.valorTexto ? `• Valor: ${escaparHtml(inc.valorTexto)}` : ""}</p>` : ``}
      </div>`).join("");

    if (todasSemData.length === 0 && incon.length === 0 && prazosAtivos.length === 0) {
      area.innerHTML = `<div class="bg-white rounded-3xl border border-soft-mint-border p-10 text-center text-xs font-semibold text-soft-mint-deep shadow-card">Nenhuma pendência sem data ou inconsistência detectada nas planilhas!</div>`;
      return;
    }

    area.innerHTML = `
      <div class="space-y-4">
        ${incon.length > 0 ? `<div class="space-y-2"><h4 class="font-display text-sm font-semibold text-soft-pink-deep px-1">Inconsistências para Conferência (${incon.length})</h4>${inconHtml}</div>` : ``}
        ${todasSemData.length > 0 ? `
          <div class="space-y-2.5">
            <div class="px-1">
              <h4 class="font-display text-sm font-semibold text-soft-yellow-deep">Pendências sem Data de Vencimento (${todasSemData.length})</h4>
              <p class="text-[11px] text-soft-muted">Selecione as cobranças (por CEG, caixa ou pessoa) para definir o vencimento em lote sem mexer na planilha nem duplicar cobranças.</p>
            </div>
            ${barraLoteSemData}
            <div id="inadAvisoListaSemData" class="space-y-2">${semDataHtml}</div>
          </div>` : ``}
        ${prazosAtivosHtml}
      </div>`;
  }

  /* ==========================================
     SUB-ABA: HISTÓRICO PERMANENTE
     ========================================== */
  async function carregarHistorico() {
    const area = document.getElementById("inadConteudoPrincipal");
    if (area) area.innerHTML = `<div class="bg-white rounded-3xl border border-soft-border p-8 text-center text-xs font-semibold text-soft-muted shadow-card">Carregando histórico administrativo...</div>`;
    try {
      const res = await apiHub("adminListarHistoricoInadimplencia", {
        filtros: { termo: histBusca, alvoTipo: histTipo, limite: 250 }
      });
      if (!res.sucesso) throw new Error(res.erro || "Erro ao carregar histórico.");
      historicoCache = res.historico || [];
      renderizarSubAbaHistorico(area);
    } catch (err) {
      if (area) area.innerHTML = `<div class="bg-white rounded-3xl border border-soft-pink-border p-8 text-center text-xs font-bold text-soft-pink-deep">Erro: ${escaparHtml(err.message)}</div>`;
    }
  }

  function renderizarSubAbaHistorico(area) {
    if (!area) return;
    const itensHtml = historicoCache.length === 0
      ? `<div class="p-8 text-center text-xs font-semibold text-soft-muted">Nenhum registro no histórico para este filtro.</div>`
      : historicoCache.map(h => `
          <div class="bg-white rounded-2xl border border-soft-border p-3.5 text-xs space-y-1 shadow-card">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="font-bold text-soft-pink-deep">${escaparHtml(h.acao)}</span>
                ${h.alvoId ? `<span class="text-[10px] font-bold bg-soft-bg border border-soft-border text-soft-muted px-2 py-0.5 rounded-full">${escaparHtml(h.alvoId)}</span>` : ``}
                ${h.handle ? `<span class="text-[10px] font-bold bg-soft-blue-soft text-soft-blue-deep px-2 py-0.5 rounded-full">@${escaparHtml(h.handle)}</span>` : ``}
                ${h.cegNome ? `<span class="text-[11px] font-semibold text-soft-ink">${escaparHtml(h.cegNome)}</span>` : ``}
              </div>
              <span class="text-[11px] font-semibold text-soft-faint">${escaparHtml(h.admin)} • ${escaparHtml(h.dataHora)}</span>
            </div>
            ${h.resumoAntes ? `<p class="text-[11px] text-soft-muted"><strong>Antes:</strong> ${escaparHtml(h.resumoAntes)}</p>` : ``}
            ${h.resumoDepois ? `<p class="text-[11px] text-soft-ink"><strong>Depois:</strong> ${escaparHtml(h.resumoDepois)}</p>` : ``}
            ${h.observacao ? `<p class="text-[11px] text-soft-faint italic">Obs: ${escaparHtml(h.observacao)}</p>` : ``}
          </div>`).join("");

    area.innerHTML = `
      <div class="space-y-3">
        <div class="bg-white rounded-3xl border border-soft-border p-3 flex flex-col sm:flex-row gap-2 shadow-card">
          <input type="text" value="${escaparHtml(histBusca)}" oninput="AdminInadimplencia.setHistBusca(this.value)" placeholder="Pesquisar por @, CEG, admin ou ID..." class="flex-1 rounded-full border border-soft-border bg-soft-bg px-3.5 py-1.5 text-xs font-semibold text-soft-ink">
          <select onchange="AdminInadimplencia.setHistTipo(this.value)" class="rounded-full border border-soft-border bg-soft-bg px-3.5 py-1.5 text-xs font-bold text-soft-ink">
            <option value="" ${histTipo === "" ? "selected" : ""}>Todos os eventos</option>
            <option value="lote_admin" ${histTipo === "lote_admin" ? "selected" : ""}>Lotes</option>
            <option value="cobranca_admin" ${histTipo === "cobranca_admin" ? "selected" : ""}>Cobranças manuais</option>
            <option value="prazo_planilha" ${histTipo === "prazo_planilha" ? "selected" : ""}>Prazos (Planilha)</option>
            <option value="extensao_admin" ${histTipo === "extensao_admin" ? "selected" : ""}>Extensões (Admin)</option>
            <option value="extensao_planilha" ${histTipo === "extensao_planilha" ? "selected" : ""}>Extensões (Planilha)</option>
            <option value="cores_planilha" ${histTipo === "cores_planilha" ? "selected" : ""}>Cores (#ce1614)</option>
          </select>
          <button type="button" onclick="AdminInadimplencia.carregarHistorico()" class="text-xs font-bold bg-soft-pink text-white px-4 py-1.5 rounded-full cursor-pointer">Filtrar</button>
        </div>
        <div class="space-y-2">${itensHtml}</div>
      </div>`;
  }

  function setHistBusca(v) { histBusca = String(v || ""); }
  function setHistTipo(v) { histTipo = String(v || ""); carregarHistorico(); }

  /* ==========================================
     SINCRONIZAÇÃO DE CORES (#ce1614) NAS PLANILHAS
     ========================================== */
  function sincronizarCoresPlanilhas() {
    AdminPanel.pedirConfirmacao({
      titulo: "Sincronizar cor #ce1614 nas planilhas?",
      mensagem: "Aplica #ce1614 apenas na cor da fonte das células de valor com multa ativa e restaura a cor original exata das células já pagas ou estendidas (com validação de 5 fatores). Nenhum valor numérico ou fundo será alterado.",
      textoBotao: "Sincronizar cores",
      onConfirm: async () => {
        try {
          mostrarToast("Sincronizando cores das planilhas...", "aviso");
          const res = await apiHub("adminSincronizarCoresInadimplencia");
          if (!res.sucesso) throw new Error(res.erro || "Falha ao sincronizar cores.");
          const alerts = (res.alertasManual || []).length;
          SoundFX.play("success");
          mostrarToast(
            `Cores sincronizadas! ${res.aplicados} pintada(s) em #ce1614, ${res.restaurados} restaurada(s)${alerts ? `, ${alerts} para conferência manual (veja o Histórico)` : ""}.`,
            alerts ? "aviso" : "sucesso"
          );
          if (subAbaAtual === "historico") carregarHistorico();
        } catch (err) {
          SoundFX.play("error");
          mostrarToast("Erro ao sincronizar cores: " + err.message, "erro");
        }
      }
    });
  }

  /* ==========================================
     MODAL: EXTENSÃO DE PRAZO (PLANILHA OU ADMIN)
     ========================================== */
  function abrirModalExtensao(encodedPayload) {
    try {
      extensaoAlvo = JSON.parse(decodeURIComponent(encodedPayload));
    } catch (e) { return; }

    SoundFX.play("click");
    document.getElementById("inadExtResumo").innerHTML = `
      <p><strong class="text-soft-ink">Joiner:</strong> ${escaparHtml(extensaoAlvo.joinerNome)} ${extensaoAlvo.handle ? `(@${escaparHtml(extensaoAlvo.handle)})` : ""}</p>
      <p><strong class="text-soft-ink">CEG:</strong> ${escaparHtml(extensaoAlvo.cegNome)}</p>
      <p><strong class="text-soft-ink">Cobrança:</strong> ${escaparHtml(extensaoAlvo.descricao)} (${extensaoAlvo.alvoTipo === "admin" ? extensaoAlvo.alvoId : "Planilha"})</p>`;

    const extAtual = extensaoAlvo.extensao;
    document.getElementById("inadExtData").value = extAtual ? isoParaDataInput(extAtual.novoLimiteIso) : hojeInputSP();
    document.getElementById("inadExtHora").value = extAtual ? isoParaHoraInput(extAtual.novoLimiteIso) : "19:00";
    document.getElementById("inadExtObs").value = extAtual ? (extAtual.observacao || "") : "";

    const btnRev = document.getElementById("btnInadExtRevogar");
    if (btnRev) btnRev.classList.toggle("hidden", !extAtual);

    const errEl = document.getElementById("inadExtErro");
    if (errEl) errEl.classList.add("hidden");

    abrirModalSuave("modalAdminExtensaoPrazo");
  }

  async function salvarExtensao(evt) {
    if (evt) evt.preventDefault();
    if (!extensaoAlvo) return;

    const novaData = document.getElementById("inadExtData").value;
    const novaHora = document.getElementById("inadExtHora").value || "19:00";
    const observacao = (document.getElementById("inadExtObs").value || "").trim();
    const btn = document.getElementById("btnInadExtSalvar");
    const errEl = document.getElementById("inadExtErro");
    if (errEl) errEl.classList.add("hidden");

    btn.disabled = true;
    btn.textContent = "Salvando...";
    try {
      const res = await apiHub("adminSalvarExtensaoPrazo", {
        ...extensaoAlvo,
        novaData,
        novaHora,
        observacao
      });
      if (!res.sucesso) throw new Error(res.erro || "Erro ao salvar extensão.");

      SoundFX.play("success");
      fecharModalSuave("modalAdminExtensaoPrazo");
      mostrarToast("Extensão de prazo salva! Nenhuma multa incide enquanto estiver válida.", "sucesso");
      atualizarDadosERenderizar(res.relatorio);
    } catch (err) {
      SoundFX.play("error");
      if (errEl) { errEl.textContent = err.message; errEl.classList.remove("hidden"); }
    } finally {
      btn.disabled = false;
      btn.textContent = "Salvar extensão";
    }
  }

  function revogarExtensao(extensaoId) {
    const id = extensaoId || (extensaoAlvo && extensaoAlvo.extensao && extensaoAlvo.extensao.extensaoId);
    if (!id) return;
    AdminPanel.pedirConfirmacao({
      titulo: "Revogar extensão de prazo?",
      mensagem: "A cobrança voltará a seguir o vencimento original imediatamente (o registro permanece no histórico).",
      textoBotao: "Sim, revogar",
      perigoso: true,
      onConfirm: async () => {
        try {
          const res = await apiHub("adminRemoverExtensaoPrazo", { extensaoId: id });
          if (!res.sucesso) throw new Error(res.erro || "Erro ao revogar.");
          fecharModalSuave("modalAdminExtensaoPrazo");
          SoundFX.play("click");
          mostrarToast("Extensão revogada.", "aviso");
          atualizarDadosERenderizar(res.relatorio);
        } catch (err) {
          mostrarToast("Erro: " + err.message, "erro");
        }
      }
    });
  }

  /* ==========================================
     MODAL: NOVA COBRANÇA / LOTE COMPARTILHADO
     ========================================== */
  function ehModoFixoNova(modo) {
    return modo === "fixo_todas" || modo === "fixo_selecionadas";
  }

  function atualizarRotuloValorNova() {
    const lbl = document.getElementById("inadNovaValorLabel");
    const inp = document.getElementById("inadNovaValorTotal");
    const fixo = ehModoFixoNova(novaModo);
    if (lbl) lbl.textContent = fixo ? "Valor por joiner (R$) *" : "Valor total (R$) *";
    if (inp) inp.placeholder = fixo ? "Ex: 3,00" : "Ex: 150,00";
  }

  function abrirModalNovaCobranca() {
    SoundFX.play("click");
    novaParticipantesCeg = [];
    novaModo = "igual";
    novaBuscaPart = "";
    novaConflitosPendentes = false;

    const selCeg = document.getElementById("inadNovaCeg");
    const cegs = (dados && dados.cegsDisponiveis) || [];
    selCeg.innerHTML = `<option value="">Selecione a CEG...</option>` +
      cegs.map(c => `<option value="${escaparHtml(c.tipo)}||${escaparHtml(c.nome)}">[${c.tipo === "inter" ? "Inter" : "Nacional"}] ${escaparHtml(c.nome)}</option>`).join("");

    document.getElementById("inadNovaCategoria").value = "frete_nacional";
    document.getElementById("inadNovaTitulo").value = "";
    document.getElementById("inadNovaValorTotal").value = "";
    document.getElementById("inadNovaData").value = hojeInputSP();
    document.getElementById("inadNovaHora").value = "19:00";
    document.getElementById("inadNovaObs").value = "";
    document.getElementById("inadNovaModo").value = "igual";
    document.getElementById("inadNovaAvulsaNome").value = "";
    document.getElementById("inadNovaConflitoBox").classList.add("hidden");
    document.getElementById("inadNovaErro").classList.add("hidden");

    atualizarRotuloValorNova();
    renderizarListaParticipantesNova();
    abrirModalSuave("modalAdminNovaCobranca");
  }

  async function aoSelecionarCegNova() {
    const val = document.getElementById("inadNovaCeg").value;
    novaParticipantesCeg = [];
    novaConflitosPendentes = false;
    document.getElementById("inadNovaConflitoBox").classList.add("hidden");

    if (!val) {
      renderizarListaParticipantesNova();
      return;
    }

    const [cegTipo, cegNome] = val.split("||");
    const box = document.getElementById("inadNovaListaParticipantes");
    box.innerHTML = `<div class="p-4 text-center text-xs font-semibold text-soft-muted">Buscando participantes ativas de ${escaparHtml(cegNome)}...</div>`;

    try {
      const res = await apiHub("adminListarParticipantesCegInadimplencia", { cegTipo, cegNome });
      if (!res.sucesso) throw new Error(res.erro || "Erro ao listar participantes.");
      novaParticipantesCeg = (res.participantes || []).map(p => ({
        ...p,
        selecionada: true,
        valorCentavos: 0
      }));
      recalcularDistribuicaoNova();
    } catch (err) {
      box.innerHTML = `<div class="p-4 text-center text-xs font-bold text-soft-pink-deep">Erro: ${escaparHtml(err.message)}</div>`;
    }
  }

  function aoMudarModoNova() {
    novaModo = document.getElementById("inadNovaModo").value;
    if (novaModo === "igual" || novaModo === "manual" || novaModo === "fixo_todas") {
      novaParticipantesCeg.forEach(p => { p.selecionada = true; });
    }
    atualizarRotuloValorNova();
    recalcularDistribuicaoNova();
  }

  function recalcularDistribuicaoNova() {
    const valorDigitadoC = parseInputCentavos(document.getElementById("inadNovaValorTotal")?.value || "");
    if (novaModo === "igual" || novaModo === "selecionadas_igual") {
      const alvo = novaParticipantesCeg.filter(p => novaModo === "igual" || p.selecionada);
      const partes = dividirIgualEmCentavos(valorDigitadoC, alvo.length);
      alvo.forEach((p, idx) => { p.valorCentavos = partes[idx] || 0; });
      novaParticipantesCeg.forEach(p => { if (novaModo === "selecionadas_igual" && !p.selecionada) p.valorCentavos = 0; });
    } else if (ehModoFixoNova(novaModo)) {
      novaParticipantesCeg.forEach(p => {
        if (novaModo === "fixo_todas" || p.selecionada) p.valorCentavos = valorDigitadoC;
        else p.valorCentavos = 0;
      });
    }
    renderizarListaParticipantesNova();
  }

  function alternarParticipanteNova(idx) {
    if (!novaParticipantesCeg[idx]) return;
    novaParticipantesCeg[idx].selecionada = !novaParticipantesCeg[idx].selecionada;
    if (!novaParticipantesCeg[idx].selecionada) novaParticipantesCeg[idx].valorCentavos = 0;
    recalcularDistribuicaoNova();
  }

  function selecionarTodasNova(flag) {
    novaParticipantesCeg.forEach(p => {
      p.selecionada = flag;
      if (!flag) p.valorCentavos = 0;
    });
    recalcularDistribuicaoNova();
  }

  function alterarValorParticipanteNova(idx, strVal) {
    if (!novaParticipantesCeg[idx]) return;
    novaParticipantesCeg[idx].valorCentavos = parseInputCentavos(strVal);
    atualizarConferenciaSomaNova();
  }

  function filtrarBuscaParticipantesNova(v) {
    novaBuscaPart = String(v || "");
    renderizarListaParticipantesNova();
  }

  function atualizarConferenciaSomaNova() {
    const elConf = document.getElementById("inadNovaConferenciaSoma");
    if (!elConf) return;
    const valorDigitadoC = parseInputCentavos(document.getElementById("inadNovaValorTotal")?.value || "");
    if (novaModo === "avulsa") {
      elConf.innerHTML = `<span class="text-soft-mint-deep font-bold">Cobrança individual no valor de ${formatarBRL(valorDigitadoC)}</span>`;
      return;
    }

    const ativas = novaParticipantesCeg.filter(p => p.selecionada);
    const soma = ativas.reduce((acc, p) => acc + (p.valorCentavos || 0), 0);

    if (ativas.length === 0) {
      elConf.innerHTML = `<span class="text-soft-yellow-deep font-bold">Selecione pelo menos 1 participante.</span>`;
      return;
    }

    if (ehModoFixoNova(novaModo)) {
      if (soma <= 0 || ativas.some(p => (p.valorCentavos || 0) <= 0)) {
        elConf.innerHTML = `<span class="text-soft-yellow-deep font-bold">Informe um valor por joiner maior que R$ 0,00.</span>`;
      } else {
        const todosIguais = ativas.every(p => p.valorCentavos === valorDigitadoC);
        elConf.innerHTML = todosIguais
          ? `<span class="text-soft-mint-deep font-bold">✓ ${ativas.length} joiners × ${formatarBRL(valorDigitadoC)} = Total do lote: ${formatarBRL(soma)}</span>`
          : `<span class="text-soft-mint-deep font-bold">✓ Total do lote (${ativas.length} participantes, com ajustes manuais): ${formatarBRL(soma)}</span>`;
      }
      return;
    }

    const diff = valorDigitadoC - soma;
    if (diff === 0 && valorDigitadoC > 0) {
      elConf.innerHTML = `<span class="text-soft-mint-deep font-bold">✓ Soma exata (${ativas.length} participantes): ${formatarBRL(soma)} = ${formatarBRL(valorDigitadoC)}</span>`;
    } else {
      elConf.innerHTML = `<span class="inad-valor-multa font-bold">Divergência: soma das partes ${formatarBRL(soma)} vs total ${formatarBRL(valorDigitadoC)} (diferença: ${formatarBRL(diff)})</span>`;
    }
  }

  function renderizarListaParticipantesNova() {
    const box = document.getElementById("inadNovaListaParticipantes");
    const avulsaWrap = document.getElementById("inadNovaAvulsaWrap");
    const ctrlWrap = document.getElementById("inadNovaControlesPart");

    const ehAvulsa = novaModo === "avulsa";
    if (avulsaWrap) avulsaWrap.classList.toggle("hidden", !ehAvulsa);
    if (ctrlWrap) ctrlWrap.classList.toggle("hidden", ehAvulsa);

    if (ehAvulsa) {
      box.innerHTML = "";
      atualizarConferenciaSomaNova();
      return;
    }

    if (novaParticipantesCeg.length === 0) {
      box.innerHTML = `<div class="p-4 text-center text-xs text-soft-faint">Selecione uma CEG acima para carregar automaticamente as joiners participantes.</div>`;
      atualizarConferenciaSomaNova();
      return;
    }

    const ehSelecao = novaModo === "selecionadas_igual" || novaModo === "selecionadas_manual" || novaModo === "fixo_selecionadas";
    const termo = normTexto(novaBuscaPart);

    const linhas = novaParticipantesCeg.map((p, idx) => {
      if (termo && !normTexto(`${p.joinerNome} @${p.handle}`).includes(termo)) return "";
      return `
        <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${p.selecionada ? "bg-white border-soft-border" : "bg-soft-bg/60 border-soft-divider opacity-60"}">
          <label class="flex items-center gap-2 min-w-0 flex-1 ${ehSelecao ? "cursor-pointer" : ""}">
            ${ehSelecao ? `<input type="checkbox" ${p.selecionada ? "checked" : ""} onchange="AdminInadimplencia.alternarParticipanteNova(${idx})" class="w-4 h-4 accent-[#F27BA0] rounded cursor-pointer shrink-0">` : ``}
            <div class="min-w-0">
              <p class="text-xs font-bold text-soft-ink truncate">${escaparHtml(p.joinerNome)}</p>
              <p class="text-[10px] text-soft-muted truncate">${p.handle ? "@" + escaparHtml(p.handle) : "Sem @"}</p>
            </div>
          </label>
          <div class="flex items-center gap-1 shrink-0">
            <span class="text-[11px] font-bold text-soft-faint">R$</span>
            <input
              type="text"
              value="${p.selecionada ? centavosParaInput(p.valorCentavos) : "0,00"}"
              ${!p.selecionada ? "disabled" : ""}
              oninput="AdminInadimplencia.alterarValorParticipanteNova(${idx}, this.value)"
              class="w-20 text-right rounded-xl border border-soft-border bg-soft-bg focus:bg-white focus:border-soft-pink focus:outline-none px-2 py-1 text-xs font-bold text-soft-ink tabular-nums">
          </div>
        </div>`;
    }).join("");

    box.innerHTML = `<div class="space-y-1.5">${linhas || `<p class="text-center text-xs text-soft-faint py-3">Nenhuma joiner encontrada na busca.</p>`}</div>`;
    atualizarConferenciaSomaNova();
  }

  async function salvarNovaCobranca(evt, forcarDuplicidade = false) {
    if (evt) evt.preventDefault();

    const errEl = document.getElementById("inadNovaErro");
    const confBox = document.getElementById("inadNovaConflitoBox");
    const btn = document.getElementById("btnInadNovaSalvar");
    if (errEl) errEl.classList.add("hidden");

    const cegVal = document.getElementById("inadNovaCeg").value;
    if (!cegVal) {
      errEl.textContent = "Selecione a CEG.";
      errEl.classList.remove("hidden");
      return;
    }

    const [cegTipo, cegNome] = cegVal.split("||");
    const categoria = document.getElementById("inadNovaCategoria").value;
    const tituloCaixa = (document.getElementById("inadNovaTitulo").value || "").trim() || rotuloCategoria(categoria);
    const valorDigitadoCentavos = parseInputCentavos(document.getElementById("inadNovaValorTotal").value);
    const vencimentoData = document.getElementById("inadNovaData").value;
    const vencimentoHora = document.getElementById("inadNovaHora").value || "19:00";
    const observacao = (document.getElementById("inadNovaObs").value || "").trim();

    let participantes = [];
    if (novaModo === "avulsa") {
      const avNome = (document.getElementById("inadNovaAvulsaNome").value || "").trim();
      if (!avNome) {
        errEl.textContent = "Informe o Nome + @ da joiner.";
        errEl.classList.remove("hidden");
        return;
      }
      participantes = [{ joinerOriginal: avNome, joinerNome: avNome, valorCentavos: valorDigitadoCentavos }];
    } else {
      participantes = novaParticipantesCeg
        .filter(p => p.selecionada)
        .map(p => ({ handle: p.handle, joinerNome: p.joinerNome, valorCentavos: p.valorCentavos }));
    }

    const soma = participantes.reduce((acc, p) => acc + (p.valorCentavos || 0), 0);
    const valorTotalCentavos = ehModoFixoNova(novaModo) ? soma : valorDigitadoCentavos;

    if (participantes.length === 0 || valorTotalCentavos <= 0 || participantes.some(p => (p.valorCentavos || 0) <= 0) || soma !== valorTotalCentavos) {
      errEl.textContent = ehModoFixoNova(novaModo)
        ? "Selecione pelo menos uma joiner e informe um valor maior que R$ 0,00."
        : `A soma das parcelas (${formatarBRL(soma)}) precisa ser exatamente igual ao valor total (${formatarBRL(valorTotalCentavos)}).`;
      errEl.classList.remove("hidden");
      return;
    }

    btn.disabled = true;
    btn.textContent = "Salvando...";
    try {
      const res = await apiHub("adminCriarCobrancaInadimplencia", {
        cegTipo,
        cegNome,
        categoria,
        tituloCaixa,
        modoDistribuicao: novaModo,
        valorTotalCentavos,
        vencimentoData,
        vencimentoHora,
        observacao,
        ehLote: novaModo !== "avulsa" && participantes.length > 1,
        participantes,
        confirmarDuplicidade: forcarDuplicidade
      });

      if (!res.sucesso) {
        if (res.requerConfirmacaoDuplicidade && Array.isArray(res.conflitos)) {
          novaConflitosPendentes = true;
          document.getElementById("inadNovaConflitoLista").innerHTML = res.conflitos.map(c =>
            `<li><strong>${escaparHtml(c.joiner)}:</strong> ${escaparHtml(c.detalhe)}</li>`
          ).join("");
          confBox.classList.remove("hidden");
          SoundFX.play("error");
          return;
        }
        throw new Error(res.erro || "Não foi possível salvar.");
      }

      SoundFX.play("success");
      fecharModalSuave("modalAdminNovaCobranca");
      mostrarToast(res.loteId ? `Lote ${res.loteId} criado com sucesso!` : "Cobrança cadastrada com sucesso!", "sucesso");
      atualizarDadosERenderizar(res.relatorio);
    } catch (err) {
      SoundFX.play("error");
      errEl.textContent = err.message;
      errEl.classList.remove("hidden");
    } finally {
      btn.disabled = false;
      btn.textContent = "Salvar Cobrança";
    }
  }

  /* ==========================================
     MODAL: EDIÇÃO DE LOTE (COM PRÉVIA OBRIGATÓRIA)
     ========================================== */
  function abrirModalEditarLote(loteId) {
    const lote = (dados?.lotes || []).find(l => l.loteId === loteId);
    if (!lote || !lote.podeEditar) return;

    SoundFX.play("click");
    loteEdicaoAtual = lote;
    loteEdicaoEtapa = "editar";
    loteEdicaoValores = {};
    (lote.parcelas || []).forEach(p => {
      if (p.status === "Ativo") loteEdicaoValores[p.id] = p.valorOriginalCentavos;
    });

    document.getElementById("inadEditLoteSub").textContent = `${lote.loteId} • ${lote.cegNome} (${rotuloCategoria(lote.categoria)})`;
    document.getElementById("inadEditLoteTitulo").value = lote.tituloCaixa || "";
    document.getElementById("inadEditLoteValorTotal").value = centavosParaInput(lote.valorTotalVigenteCentavos);
    document.getElementById("inadEditLoteData").value = isoParaDataInput(lote.vencimentoIso);
    document.getElementById("inadEditLoteHora").value = isoParaHoraInput(lote.vencimentoIso);
    document.getElementById("inadEditLoteObs").value = lote.observacao || "";
    document.getElementById("inadEditLoteErro").classList.add("hidden");

    renderizarCorpoEdicaoLote();
    abrirModalSuave("modalAdminEditarLote");
  }

  function dividirSaldoIgualEdicaoLote() {
    if (!loteEdicaoAtual) return;
    const novoTotal = parseInputCentavos(document.getElementById("inadEditLoteValorTotal").value);
    const totalPago = loteEdicaoAtual.valorPagoCentavos || 0;
    const ativas = (loteEdicaoAtual.parcelas || []).filter(p => p.status === "Ativo");
    const saldo = Math.max(0, novoTotal - totalPago);
    const partes = dividirIgualEmCentavos(saldo, ativas.length);
    ativas.forEach((p, idx) => { loteEdicaoValores[p.id] = partes[idx] || 0; });
    renderizarCorpoEdicaoLote();
  }

  function alterarValorParcelaEdicaoLote(cobId, strVal) {
    loteEdicaoValores[cobId] = parseInputCentavos(strVal);
    atualizarResumoMathEdicaoLote();
  }

  function atualizarResumoMathEdicaoLote() {
    const el = document.getElementById("inadEditLoteMath");
    if (!el || !loteEdicaoAtual) return;
    const novoTotal = parseInputCentavos(document.getElementById("inadEditLoteValorTotal").value);
    const totalPago = loteEdicaoAtual.valorPagoCentavos || 0;
    const ativas = (loteEdicaoAtual.parcelas || []).filter(p => p.status === "Ativo");
    const somaAtivas = ativas.reduce((acc, p) => acc + (loteEdicaoValores[p.id] || 0), 0);

    if (novoTotal < totalPago) {
      el.innerHTML = `<span class="inad-valor-multa font-bold">Bloqueado: novo total (${formatarBRL(novoTotal)}) é menor que o valor já pago (${formatarBRL(totalPago)}).</span>`;
    } else if (novoTotal === totalPago) {
      el.innerHTML = `<span class="text-soft-yellow-deep font-bold">Saldo restante R$ 0,00. Para encerrar as abertas sem alterar as pagas, use "Cancelar parcelas abertas".</span>`;
    } else if (totalPago + somaAtivas !== novoTotal) {
      el.innerHTML = `<span class="inad-valor-multa font-bold">Já pago (${formatarBRL(totalPago)}) + Abertas (${formatarBRL(somaAtivas)}) = ${formatarBRL(totalPago + somaAtivas)} ≠ Novo total (${formatarBRL(novoTotal)})</span>`;
    } else {
      el.innerHTML = `<span class="text-soft-mint-deep font-bold">✓ Fecha exatamente: Já pago (${formatarBRL(totalPago)}) + Abertas (${formatarBRL(somaAtivas)}) = ${formatarBRL(novoTotal)}</span>`;
    }
  }

  function renderizarCorpoEdicaoLote() {
    if (!loteEdicaoAtual) return;
    const editWrap = document.getElementById("inadEditLoteFormWrap");
    const prevWrap = document.getElementById("inadEditLotePreviaWrap");
    const btnAvancar = document.getElementById("btnInadEditLoteAvancar");
    const btnVoltar = document.getElementById("btnInadEditLoteVoltar");
    const btnConfirmar = document.getElementById("btnInadEditLoteConfirmar");

    const ehPrevia = loteEdicaoEtapa === "previa";
    editWrap.classList.toggle("hidden", ehPrevia);
    prevWrap.classList.toggle("hidden", !ehPrevia);
    btnAvancar.classList.toggle("hidden", ehPrevia);
    btnVoltar.classList.toggle("hidden", !ehPrevia);
    btnConfirmar.classList.toggle("hidden", !ehPrevia);

    if (!ehPrevia) {
      const listaEl = document.getElementById("inadEditLoteListaParcelas");
      listaEl.innerHTML = (loteEdicaoAtual.parcelas || []).map(p => {
        if (p.status === "Pago") {
          return `
            <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-soft-mint-soft/50 border border-soft-mint-border text-xs">
              <div><strong class="text-soft-ink">${escaparHtml(p.joinerNome)}</strong> <span class="text-[10px] font-bold text-soft-mint-deep bg-white border border-soft-mint-border px-2 py-0.5 rounded-full ml-1">Pago • Inalterado</span></div>
              <span class="font-bold text-soft-mint-deep tabular-nums">${formatarBRL(p.valorOriginalCentavos)}</span>
            </div>`;
        }
        if (p.status === "Cancelado") {
          return `
            <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-soft-bg border border-soft-divider text-xs opacity-60">
              <div><span class="font-semibold text-soft-muted line-through">${escaparHtml(p.joinerNome)}</span> <span class="text-[10px] font-bold text-soft-muted bg-white border border-soft-border px-2 py-0.5 rounded-full ml-1">Cancelado • Ignorado</span></div>
              <span class="text-soft-faint tabular-nums">—</span>
            </div>`;
        }
        return `
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-soft-border text-xs">
            <div class="min-w-0">
              <strong class="text-soft-ink">${escaparHtml(p.joinerNome)}</strong>
              <span class="text-[10px] font-bold text-soft-yellow-deep bg-soft-yellow-soft border border-soft-yellow-border px-2 py-0.5 rounded-full ml-1">Ativo</span>
              ${p.extensao ? `<span class="block text-[10px] text-soft-blue-deep font-semibold mt-0.5">Extensão preservada (${escaparHtml(p.extensao.novoLimiteTexto)})</span>` : ``}
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <span class="text-[11px] font-bold text-soft-faint">R$</span>
              <input type="text" value="${centavosParaInput(loteEdicaoValores[p.id] || 0)}" oninput="AdminInadimplencia.alterarValorParcelaEdicaoLote('${p.id}', this.value)" class="w-20 text-right rounded-xl border border-soft-border bg-soft-bg focus:bg-white focus:border-soft-pink px-2 py-1 text-xs font-bold tabular-nums">
            </div>
          </div>`;
      }).join("");
      atualizarResumoMathEdicaoLote();
    } else {
      const novoTotal = parseInputCentavos(document.getElementById("inadEditLoteValorTotal").value);
      const totalPago = loteEdicaoAtual.valorPagoCentavos || 0;
      const ativas = (loteEdicaoAtual.parcelas || []).filter(p => p.status === "Ativo");
      const somaAtivas = ativas.reduce((acc, p) => acc + (loteEdicaoValores[p.id] || 0), 0);

      prevWrap.innerHTML = `
        <div class="bg-soft-blush/80 border border-soft-pink-border rounded-2xl p-3.5 text-xs space-y-1">
          <p class="font-display text-sm font-semibold text-soft-pink-deep">Prévia obrigatória antes de salvar</p>
          <p class="text-soft-ink"><strong>Conferência exata:</strong> Já pago (${formatarBRL(totalPago)}) + Abertas recalculadas (${formatarBRL(somaAtivas)}) = <strong>${formatarBRL(novoTotal)}</strong></p>
          <p class="text-soft-muted">Parcelas pagas permanecem inalteradas, parcelas canceladas continuam ignoradas e extensões existentes ficam preservadas (valendo sempre o maior prazo).</p>
        </div>
        <div class="space-y-1.5 max-h-60 overflow-y-auto custom-scroll">
          ${(loteEdicaoAtual.parcelas || []).map(p => {
            if (p.status === "Pago") {
              return `<div class="flex justify-between items-center px-3 py-2 rounded-xl bg-soft-mint-soft/50 border border-soft-mint-border text-xs"><span><strong>${escaparHtml(p.joinerNome)}</strong> • Pago (Inalterado)</span><strong class="tabular-nums">${formatarBRL(p.valorOriginalCentavos)}</strong></div>`;
            }
            if (p.status === "Cancelado") {
              return `<div class="flex justify-between items-center px-3 py-2 rounded-xl bg-soft-bg border border-soft-divider text-xs opacity-60"><span>${escaparHtml(p.joinerNome)} • Cancelado (Ignorado)</span><span>—</span></div>`;
            }
            const novoVal = loteEdicaoValores[p.id] || 0;
            return `<div class="flex justify-between items-center px-3 py-2 rounded-xl bg-white border border-soft-border text-xs"><span><strong>${escaparHtml(p.joinerNome)}</strong> (Ativo)</span><span class="tabular-nums"><span class="text-soft-muted line-through mr-1.5">${formatarBRL(p.valorOriginalCentavos)}</span><strong class="text-soft-pink-deep">${formatarBRL(novoVal)}</strong></span></div>`;
          }).join("")}
        </div>`;
    }
  }

  function avancarPreviaEdicaoLote() {
    if (!loteEdicaoAtual) return;
    const errEl = document.getElementById("inadEditLoteErro");
    errEl.classList.add("hidden");

    const novoTotal = parseInputCentavos(document.getElementById("inadEditLoteValorTotal").value);
    const totalPago = loteEdicaoAtual.valorPagoCentavos || 0;
    const ativas = (loteEdicaoAtual.parcelas || []).filter(p => p.status === "Ativo");
    const somaAtivas = ativas.reduce((acc, p) => acc + (loteEdicaoValores[p.id] || 0), 0);

    if (novoTotal <= totalPago) {
      errEl.textContent = novoTotal < totalPago
        ? `O novo valor total (${formatarBRL(novoTotal)}) não pode ser menor que o valor já pago (${formatarBRL(totalPago)}).`
        : "O novo valor total é igual ao valor já pago. Use o cancelamento do lote para encerrar apenas as parcelas em aberto.";
      errEl.classList.remove("hidden");
      return;
    }
    if (ativas.some(p => (loteEdicaoValores[p.id] || 0) <= 0)) {
      errEl.textContent = "Todas as parcelas em aberto precisam ter valor maior que R$ 0,00.";
      errEl.classList.remove("hidden");
      return;
    }
    if (totalPago + somaAtivas !== novoTotal) {
      errEl.textContent = `A soma (Já pago ${formatarBRL(totalPago)} + Abertas ${formatarBRL(somaAtivas)}) precisa fechar exatamente em ${formatarBRL(novoTotal)}.`;
      errEl.classList.remove("hidden");
      return;
    }

    SoundFX.play("click");
    loteEdicaoEtapa = "previa";
    renderizarCorpoEdicaoLote();
  }

  function voltarEdicaoLote() {
    loteEdicaoEtapa = "editar";
    renderizarCorpoEdicaoLote();
  }

  async function confirmarEdicaoLote() {
    if (!loteEdicaoAtual) return;
    const btn = document.getElementById("btnInadEditLoteConfirmar");
    const errEl = document.getElementById("inadEditLoteErro");
    errEl.classList.add("hidden");

    const ativas = (loteEdicaoAtual.parcelas || []).filter(p => p.status === "Ativo");
    btn.disabled = true;
    btn.textContent = "Salvando...";
    try {
      const res = await apiHub("adminEditarLoteInadimplencia", {
        loteId: loteEdicaoAtual.loteId,
        tituloCaixa: (document.getElementById("inadEditLoteTitulo").value || "").trim(),
        novoValorTotalCentavos: parseInputCentavos(document.getElementById("inadEditLoteValorTotal").value),
        vencimentoData: document.getElementById("inadEditLoteData").value,
        vencimentoHora: document.getElementById("inadEditLoteHora").value || "19:00",
        observacao: (document.getElementById("inadEditLoteObs").value || "").trim(),
        parcelasAtivas: ativas.map(p => ({ id: p.id, valorCentavos: loteEdicaoValores[p.id] }))
      });
      if (!res.sucesso) throw new Error(res.erro || "Erro ao editar lote.");

      SoundFX.play("success");
      fecharModalSuave("modalAdminEditarLote");
      mostrarToast("Lote atualizado com sucesso! Parcelas pagas e extensões preservadas.", "sucesso");
      atualizarDadosERenderizar(res.relatorio);
    } catch (err) {
      SoundFX.play("error");
      errEl.textContent = err.message;
      errEl.classList.remove("hidden");
    } finally {
      btn.disabled = false;
      btn.textContent = "Confirmar alterações do lote";
    }
  }

  function cancelarLote(loteId) {
    const l = (dados?.lotes || []).find(x => x.loteId === loteId);
    if (!l || !l.podeCancelar) return;
    const msg = l.qtdPagas > 0
      ? `Isso cancelará SOMENTE as ${l.qtdAtivas} parcela(s) em aberto do lote "${l.tituloCaixa}". As ${l.qtdPagas} parcela(s) já pagas permanecerão preservadas no histórico e o lote ficará como "Cancelado parcialmente".`
      : `Todas as ${l.qtdAtivas} parcela(s) em aberto do lote "${l.tituloCaixa}" serão canceladas (o histórico será preservado).`;

    AdminPanel.pedirConfirmacao({
      titulo: l.qtdPagas > 0 ? "Cancelar parcialmente o lote?" : "Cancelar lote?",
      mensagem: msg,
      textoBotao: "Confirmar cancelamento",
      perigoso: true,
      onConfirm: async () => {
        try {
          const res = await apiHub("adminCancelarLoteInadimplencia", { loteId });
          if (!res.sucesso) throw new Error(res.erro || "Erro ao cancelar lote.");
          SoundFX.play("click");
          mostrarToast("Cancelamento concluído e registrado no histórico.", "aviso");
          atualizarDadosERenderizar(res.relatorio);
        } catch (err) {
          mostrarToast("Erro: " + err.message, "erro");
        }
      }
    });
  }

  /* ==========================================
     COBRANÇA MANUAL INDIVIDUAL: EDITAR, QUITAR, CANCELAR
     ========================================== */
  function encontrarCobrancaManualPorId(id) {
    const av = (dados?.cobrancasAdminAvulsas || []).find(c => c.id === id);
    if (av) return av;
    for (const l of (dados?.lotes || [])) {
      const p = (l.parcelas || []).find(x => x.id === id);
      if (p) return p;
    }
    return null;
  }

  function abrirModalEditarCobranca(id) {
    const cob = encontrarCobrancaManualPorId(id);
    if (!cob || cob.status !== "Ativo") return;
    SoundFX.play("click");
    cobrancaEdicaoAtual = cob;

    document.getElementById("inadEditCobSub").textContent = `${cob.id} • ${cob.joinerNome} (${cob.cegNome})`;
    document.getElementById("inadEditCobCategoria").value = cob.categoria || "item";
    document.getElementById("inadEditCobDesc").value = cob.descricao || "";
    document.getElementById("inadEditCobValor").value = centavosParaInput(cob.valorOriginalCentavos);
    document.getElementById("inadEditCobData").value = isoParaDataInput(cob.vencimentoIso);
    document.getElementById("inadEditCobHora").value = isoParaHoraInput(cob.vencimentoIso);
    document.getElementById("inadEditCobObs").value = cob.observacao || "";
    document.getElementById("inadEditCobErro").classList.add("hidden");
    abrirModalSuave("modalAdminEditarCobranca");
  }

  async function salvarEdicaoCobranca(evt) {
    if (evt) evt.preventDefault();
    if (!cobrancaEdicaoAtual) return;
    const btn = document.getElementById("btnInadEditCobSalvar");
    const errEl = document.getElementById("inadEditCobErro");
    errEl.classList.add("hidden");

    btn.disabled = true;
    btn.textContent = "Salvando...";
    try {
      const res = await apiHub("adminEditarCobrancaInadimplencia", {
        id: cobrancaEdicaoAtual.id,
        categoria: document.getElementById("inadEditCobCategoria").value,
        descricao: (document.getElementById("inadEditCobDesc").value || "").trim(),
        valorOriginalCentavos: parseInputCentavos(document.getElementById("inadEditCobValor").value),
        vencimentoData: document.getElementById("inadEditCobData").value,
        vencimentoHora: document.getElementById("inadEditCobHora").value || "19:00",
        observacao: (document.getElementById("inadEditCobObs").value || "").trim()
      });
      if (!res.sucesso) throw new Error(res.erro || "Erro ao editar cobrança.");
      SoundFX.play("success");
      fecharModalSuave("modalAdminEditarCobranca");
      mostrarToast("Cobrança atualizada e registrada no histórico!", "sucesso");
      atualizarDadosERenderizar(res.relatorio);
    } catch (err) {
      SoundFX.play("error");
      errEl.textContent = err.message;
      errEl.classList.remove("hidden");
    } finally {
      btn.disabled = false;
      btn.textContent = "Salvar alterações";
    }
  }

  function quitarCobrancaManual(id) {
    const cob = encontrarCobrancaManualPorId(id);
    AdminPanel.pedirConfirmacao({
      titulo: "Dar baixa na cobrança manual?",
      mensagem: `A cobrança ${id}${cob ? ` (${cob.joinerNome} — ${cob.descricao})` : ""} será marcada como Paga. Isso NÃO altera nenhuma parcela das planilhas de CEGs.`,
      textoBotao: "Confirmar quitação",
      onConfirm: async () => {
        try {
          const res = await apiHub("adminQuitarCobrancaInadimplencia", { id });
          if (!res.sucesso) throw new Error(res.erro || "Erro ao quitar.");
          SoundFX.play("success");
          mostrarToast("Cobrança manual quitada com sucesso!", "sucesso");
          atualizarDadosERenderizar(res.relatorio);
        } catch (err) {
          mostrarToast("Erro: " + err.message, "erro");
        }
      }
    });
  }

  function cancelarCobrancaManual(id) {
    const cob = encontrarCobrancaManualPorId(id);
    AdminPanel.pedirConfirmacao({
      titulo: "Cancelar cobrança manual?",
      mensagem: `A cobrança ${id}${cob ? ` (${cob.joinerNome} — ${cob.descricao})` : ""} será cancelada e retirada dos totais devidos (preservada no histórico). Nenhuma planilha de CEG será alterada.`,
      textoBotao: "Sim, cancelar",
      perigoso: true,
      onConfirm: async () => {
        try {
          const res = await apiHub("adminCancelarCobrancaInadimplencia", { id });
          if (!res.sucesso) throw new Error(res.erro || "Erro ao cancelar.");
          SoundFX.play("click");
          mostrarToast("Cobrança manual cancelada.", "aviso");
          atualizarDadosERenderizar(res.relatorio);
        } catch (err) {
          mostrarToast("Erro: " + err.message, "erro");
        }
      }
    });
  }

  return {
    inicializar,
    carregar,
    trocarSubAba,
    setFiltroBusca,
    setFiltroCeg,
    setFiltroCategoria,
    setOrdenacao,
    setAvisoBusca,
    setAvisoCeg,
    setAvisoCategoria,
    alternarSelecaoAviso,
    selecionarVisiveisAvisos,
    abrirModalPrazoLoteSelecionados,
    abrirModalEditarPrazoPlanilha,
    salvarPrazosPlanilhaLote,
    removerPrazoPlanilha,
    abrirDetalheJoiner,
    abrirModalExtensao,
    salvarExtensao,
    revogarExtensao,
    abrirModalNovaCobranca,
    aoSelecionarCegNova,
    aoMudarModoNova,
    recalcularDistribuicaoNova,
    alternarParticipanteNova,
    selecionarTodasNova,
    alterarValorParticipanteNova,
    filtrarBuscaParticipantesNova,
    salvarNovaCobranca,
    abrirModalEditarLote,
    dividirSaldoIgualEdicaoLote,
    alterarValorParcelaEdicaoLote,
    avancarPreviaEdicaoLote,
    voltarEdicaoLote,
    confirmarEdicaoLote,
    cancelarLote,
    abrirModalEditarCobranca,
    salvarEdicaoCobranca,
    quitarCobrancaManual,
    cancelarCobrancaManual,
    sincronizarCoresPlanilhas,
    carregarHistorico,
    setHistBusca,
    setHistTipo
  };
})();
