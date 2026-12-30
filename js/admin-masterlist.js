/* Painel Administrativo: Masterlist Unificada (Substitui a aba Fotos CEGs)
   - Seleção por dropdown (Nacionais + Internacionais) com filtros de categoria e status
   - Marcar/desmarcar Pg? com 1 clique direto na planilha oficial
   - Editar Status, Prazos, Data de chegada e Prazo de envio (somente células detectadas)
   - Adicionar e editar participantes/itens/valores
   - Marcar/restaurar linha abandonada (fundo vermelho #980000) com confirmação
   - Gerenciar Fotos do Set (upload múltiplo, subpasta/@, renomear, excluir e ampliar) */
const AdminMasterlist = (() => {
  let cegsIndice = [];
  let jaCarregou = false;
  let carregandoIndice = false;

  let filtroTipo = "todos";
  let filtroStatus = "todos";
  let chaveSelecionada = "";
  let cegAtual = null;
  let buscaParticipante = "";
  let mostrarAbandonadas = true;

  let fotosAtual = [];
  let editandoLinhaCtx = null; // { blocoIdx, rowIndex, colJoiner, colItem, ultimaLinhaDados, colunas }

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

  function apiParaTipo(tipo) {
    return tipo === "inter"
      ? { url: API_URL_INTER, token: AdminPanel.getTokenInter() }
      : { url: API_URL_NACIONAL, token: AdminPanel.getTokenNac() };
  }

  function limparCachePublicoNavegador() {
    try { sessionStorage.removeItem("bighug_ml_indice_v2"); } catch (e) {}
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

  /* ==========================================
     INICIALIZAÇÃO & ÍNDICE PARALELO
     ========================================== */
  async function inicializar(forcar = false) {
    if (!jaCarregou || forcar) {
      await carregarIndice(forcar);
    } else {
      atualizarAbasTipoUI();
      popularDropdown();
    }
  }

  async function carregarIndice(forcar = false) {
    if (carregandoIndice) return;
    carregandoIndice = true;

    const btn = document.getElementById("btnAdmMlAtualizar");
    const sel = document.getElementById("admMlSelectCeg");
    if (btn) { btn.disabled = true; btn.textContent = "Atualizando..."; }
    if (sel && !jaCarregou) sel.innerHTML = `<option value="">Carregando CEGs...</option>`;

    const qs = `${forcar ? "&forcar=1" : ""}&t=${Date.now()}`;
    const reqNac = fetch(`${API_URL_NACIONAL}?action=masterlistIndiceNacional${qs}`).then(r => r.json());
    const reqInter = fetch(`${API_URL_INTER}?action=masterlistIndiceInter${qs}`).then(r => r.json());

    try {
      const [resNac, resInter] = await Promise.allSettled([reqNac, reqInter]);
      const okNac = resNac.status === "fulfilled" && resNac.value?.sucesso && Array.isArray(resNac.value.cegs);
      const okInter = resInter.status === "fulfilled" && resInter.value?.sucesso && Array.isArray(resInter.value.cegs);

      const avisoEl = document.getElementById("admMlAvisoFonte");
      if (avisoEl) {
        if (!okNac && !okInter) {
          avisoEl.textContent = "Não foi possível carregar as planilhas agora. Tente novamente.";
          avisoEl.classList.remove("hidden");
        } else if (!okNac) {
          avisoEl.textContent = "Aviso: planilha Nacional temporariamente indisponível. Exibindo Internacionais.";
          avisoEl.classList.remove("hidden");
        } else if (!okInter) {
          avisoEl.textContent = "Aviso: planilha Internacional temporariamente indisponível. Exibindo Nacionais.";
          avisoEl.classList.remove("hidden");
        } else {
          avisoEl.classList.add("hidden");
        }
      }

      if (!okNac && !okInter) return;

      cegsIndice = (okNac ? resNac.value.cegs : []).concat(okInter ? resInter.value.cegs : []);
      jaCarregou = true;

      atualizarAbasTipoUI();
      popularSelectStatus();
      popularDropdown();

      if (forcar && cegAtual) {
        await abrirCeg(cegAtual.cegTipo, cegAtual.sheetId, cegAtual.cegNome);
      }
    } finally {
      carregandoIndice = false;
      if (btn) { btn.disabled = false; btn.textContent = "Atualizar"; }
    }
  }

  function atualizarAbasTipoUI() {
    const total = cegsIndice.length;
    const nac = cegsIndice.filter(c => c.cegTipo === "nacional").length;
    const inter = cegsIndice.filter(c => c.cegTipo === "inter").length;

    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
    setTxt("admMlCountTodos", total);
    setTxt("admMlCountNac", nac);
    setTxt("admMlCountInter", inter);

    const estilos = {
      todos: { ativo: "bg-soft-pink text-white border-soft-pink shadow-soft-btn", inativo: "bg-soft-bg text-soft-muted hover:bg-soft-pink-soft border-soft-border" },
      nacional: { ativo: "bg-soft-blue text-white border-soft-blue", inativo: "bg-soft-bg text-soft-muted hover:bg-soft-blue-soft border-soft-border" },
      inter: { ativo: "bg-soft-lilac text-white border-soft-lilac", inativo: "bg-soft-bg text-soft-muted hover:bg-soft-lilac-soft border-soft-border" }
    };

    ["todos", "nacional", "inter"].forEach(k => {
      const btn = document.getElementById(`adm-ml-tab-${k}`);
      if (!btn) return;
      const ativo = k === filtroTipo;
      btn.className = `btn-interactive inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-1.5 rounded-full border cursor-pointer ${ativo ? estilos[k].ativo : estilos[k].inativo}`;
    });
  }

  function popularSelectStatus() {
    const sel = document.getElementById("admMlFiltroStatus");
    if (!sel) return;
    const setSt = new Set();
    cegsIndice.forEach(c => { if (c.status && String(c.status).trim()) setSt.add(String(c.status).trim()); });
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

  function popularDropdown() {
    const sel = document.getElementById("admMlSelectCeg");
    if (!sel) return;
    const filtradas = obterFiltradas();

    if (filtradas.length === 0) {
      sel.disabled = true;
      sel.innerHTML = `<option value="">Nenhuma CEG disponível para este filtro</option>`;
      return;
    }

    sel.disabled = false;
    let html = `<option value="">Selecione uma CEG para gerenciar (${filtradas.length})...</option>`;

    const opt = c => {
      const val = chaveCeg(c.cegTipo, c.sheetId, c.cegNome);
      const tag = c.cegTipo === "inter" ? "[Internacional] " : "[Nacional] ";
      const st = c.status ? ` — ${c.status}` : "";
      return `<option value="${esc(val)}">${esc(tag + c.cegNome + st)}</option>`;
    };

    if (filtroTipo === "todos") {
      const nac = filtradas.filter(c => c.cegTipo === "nacional");
      const inter = filtradas.filter(c => c.cegTipo === "inter");
      if (nac.length) html += `<optgroup label="CEGs Nacionais (${nac.length})">${nac.map(opt).join("")}</optgroup>`;
      if (inter.length) html += `<optgroup label="CEGs Internacionais (${inter.length})">${inter.map(opt).join("")}</optgroup>`;
    } else {
      html += filtradas.map(opt).join("");
    }

    sel.innerHTML = html;
    if (chaveSelecionada && filtradas.some(c => chaveCeg(c.cegTipo, c.sheetId, c.cegNome) === chaveSelecionada)) {
      sel.value = chaveSelecionada;
    } else {
      sel.value = "";
    }
  }

  function filtrarTipo(tipo) {
    SoundFX.play("filter");
    filtroTipo = tipo;
    atualizarAbasTipoUI();
    popularDropdown();
  }

  function filtrarStatus(st) {
    SoundFX.play("filter");
    filtroStatus = st || "todos";
    popularDropdown();
  }

  function selecionarDropdown(val) {
    if (!val) {
      chaveSelecionada = "";
      cegAtual = null;
      const corpo = document.getElementById("admMlConteudo");
      if (corpo) corpo.innerHTML = `<div class="bg-white rounded-3xl border border-soft-border p-10 text-center text-xs font-semibold text-soft-muted shadow-card">Selecione uma CEG acima para gerenciar pagamentos, prazos, participantes e fotos do set.</div>`;
      return;
    }
    const alvo = cegsIndice.find(c => chaveCeg(c.cegTipo, c.sheetId, c.cegNome) === val);
    if (!alvo) return;
    abrirCeg(alvo.cegTipo, alvo.sheetId, alvo.cegNome);
  }

  /* ==========================================
     ABRIR CEG NO MODO ADMIN + FOTOS EM PARALELO
     ========================================== */
  async function abrirCeg(tipo, sheetId, cegNome) {
    chaveSelecionada = chaveCeg(tipo, sheetId, cegNome);
    buscaParticipante = "";
    const corpo = document.getElementById("admMlConteudo");
    if (corpo) {
      corpo.innerHTML = `
        <div class="bg-white rounded-3xl border border-soft-border p-6 space-y-3 shadow-card">
          <div class="h-6 w-1/2 rounded-xl skeleton-soft"></div>
          <div class="h-10 w-full rounded-2xl skeleton-soft"></div>
          <div class="h-10 w-full rounded-2xl skeleton-soft"></div>
          <p class="text-center text-xs font-semibold text-soft-muted pt-1">Carregando dados completos de ${esc(cegNome)}...</p>
        </div>`;
    }

    const { url, token } = apiParaTipo(tipo);
    const promDetalhe = AdminPanel.postApi(url, {
      action: "adminMasterlistDetalhe",
      token,
      sheetId,
      cegNome
    });
    const promFotos = AdminPanel.postApi(url, {
      action: "adminListarFotosCeg",
      token,
      ceg: cegNome
    }).catch(() => ({ sucesso: false, fotos: [] }));

    try {
      const resDet = await promDetalhe;
      if (!resDet.sucesso || !resDet.ceg) throw new Error(resDet.erro || "Erro ao carregar CEG.");
      cegAtual = resDet.ceg;
      renderizarPainelCeg();

      const resFotos = await promFotos;
      fotosAtual = resFotos.fotos || [];
      renderizarFotosAdmin();
    } catch (err) {
      if (err.message !== "Sessão expirada" && corpo) {
        corpo.innerHTML = `<div class="bg-white rounded-3xl border border-soft-pink-border p-8 text-center text-xs font-bold text-soft-pink-deep shadow-card">Erro: ${esc(err.message)}</div>`;
      }
    }
  }

  function atualizarBusca(val) {
    buscaParticipante = String(val || "");
    const el = document.getElementById("admMlBlocosTabela");
    if (el && cegAtual) el.innerHTML = montarHtmlBlocos();
  }

  function alternarMostrarAbandonadas(checked) {
    mostrarAbandonadas = !!checked;
    const el = document.getElementById("admMlBlocosTabela");
    if (el && cegAtual) el.innerHTML = montarHtmlBlocos();
  }

  function renderizarPainelCeg() {
    const corpo = document.getElementById("admMlConteudo");
    if (!corpo || !cegAtual) return;

    const ceg = cegAtual;
    const ehInter = ceg.cegTipo === "inter";
    const badgeTipo = ehInter
      ? `<span class="text-[11px] font-bold text-soft-lilac-deep bg-soft-lilac-soft border border-soft-lilac-border px-3 py-0.5 rounded-full">CEG Internacional</span>`
      : `<span class="text-[11px] font-bold text-soft-blue-deep bg-soft-blue-soft border border-soft-blue-border px-3 py-0.5 rounded-full">CEG Nacional</span>`;
    const badgeSt = `<span class="text-[11px] font-bold px-3 py-0.5 rounded-full border ${corStatusBadge(ceg.status)}">${esc(ceg.status || "Status não informado")}</span>`;

    const prazosChips = [];
    if (ceg.prazos?.item) prazosChips.push(`<span class="text-xs font-semibold text-soft-ink bg-soft-bg border border-soft-border px-3 py-1 rounded-full"><strong>Prazo:</strong> ${esc(ceg.prazos.item)}</span>`);
    if (ceg.prazos?.frete) prazosChips.push(`<span class="text-xs font-semibold text-soft-blue-deep bg-soft-blue-soft border border-soft-blue-border px-3 py-1 rounded-full"><strong>Frete:</strong> ${esc(ceg.prazos.frete)}</span>`);
    if (ceg.prazos?.taxa) prazosChips.push(`<span class="text-xs font-semibold text-soft-yellow-deep bg-soft-yellow-soft border border-soft-yellow-border px-3 py-1 rounded-full"><strong>Taxa RF:</strong> ${esc(ceg.prazos.taxa)}</span>`);
    if (ceg.dataChegada) prazosChips.push(`<span class="text-xs font-semibold text-soft-pink-deep bg-soft-pink-soft border border-soft-pink-border px-3 py-1 rounded-full"><strong>Chegou em:</strong> ${esc(ceg.dataChegada)}</span>`);
    if (ceg.prazoEnvio) prazosChips.push(`<span class="text-xs font-semibold text-soft-pink-deep bg-soft-pink-soft border border-soft-pink-border px-3 py-1 rounded-full"><strong>Envio até:</strong> ${esc(ceg.prazoEnvio)}</span>`);

    const temMetaEditavel = ceg.metaCells && Object.values(ceg.metaCells).some(Boolean);

    corpo.innerHTML = `
      <div class="space-y-4">
        <!-- Cabeçalho da CEG + Edição de Metadados -->
        <div class="bg-white rounded-[28px] border border-soft-border shadow-card p-5 sm:p-6 space-y-3.5 relative overflow-hidden">
          <div class="absolute top-0 inset-x-0 h-1 bg-gradient-to-r ${ehInter ? "from-soft-lilac-pastel via-soft-pink-pastel to-soft-blue-pastel" : "from-soft-blue-pastel via-soft-pink-pastel to-soft-yellow-pastel"}"></div>

          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="space-y-1.5 min-w-0">
              <div class="flex flex-wrap items-center gap-2">${badgeTipo} ${badgeSt}</div>
              <h3 class="font-display text-xl sm:text-2xl font-semibold text-soft-ink leading-tight">${esc(ceg.cegNome)}</h3>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              ${temMetaEditavel ? `
                <button type="button" data-ripple onclick="AdminMasterlist.abrirModalCabecalho()" class="btn-interactive text-xs font-bold text-soft-lilac-deep bg-soft-lilac-soft hover:bg-soft-lilac-pastel/70 border border-soft-lilac-border px-3.5 py-2 rounded-full cursor-pointer">
                  Editar Status / Prazos
                </button>` : ``}
              <button type="button" data-ripple onclick="AdminMasterlist.abrirCeg('${ceg.cegTipo}', ${ceg.sheetId}, '${String(ceg.cegNome).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}')" class="btn-interactive text-xs font-bold text-soft-blue-deep bg-soft-blue-soft hover:bg-soft-blue-pastel/60 border border-soft-blue-border px-3.5 py-2 rounded-full cursor-pointer">
                Recarregar aba
              </button>
            </div>
          </div>

          ${prazosChips.length > 0 ? `<div class="flex flex-wrap gap-2">${prazosChips.join("")}</div>` : ``}

          <div class="pt-3 border-t border-soft-divider flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-3 text-xs font-semibold text-soft-muted">
              <span><strong>${ceg.totalParticipantes}</strong> ativos • <strong class="text-soft-mint-deep">${ceg.parcelasPagas}/${ceg.totalParcelas}</strong> pagos</span>
              <label class="inline-flex items-center gap-1.5 cursor-pointer select-none text-[11px]">
                <input type="checkbox" ${mostrarAbandonadas ? "checked" : ""} onchange="AdminMasterlist.alternarMostrarAbandonadas(this.checked)" class="accent-soft-pink rounded">
                <span>Mostrar linhas abandonadas</span>
              </label>
            </div>
            <input
              type="text"
              value="${esc(buscaParticipante)}"
              oninput="AdminMasterlist.atualizarBusca(this.value)"
              placeholder="Filtrar @ ou item..."
              class="w-full md:w-64 rounded-full border border-soft-border bg-soft-bg focus:bg-white focus:border-soft-pink focus:outline-none px-4 py-1.5 text-xs font-semibold text-soft-ink">
          </div>
        </div>

        <!-- Tabela(s) Interativa(s) de Participantes -->
        <div id="admMlBlocosTabela" class="space-y-4">
          ${montarHtmlBlocos()}
        </div>

        <!-- Gestão Integrada de Fotos do Set (Substitui aba Fotos CEGs) -->
        <div class="bg-white rounded-[28px] border border-soft-border shadow-card p-5 sm:p-6 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 class="font-display text-base font-semibold text-soft-ink">Fotos do Set — ${esc(ceg.cegNome)}</h4>
              <p class="text-[11px] text-soft-muted">Adicione, renomeie ou exclua as fotos desta CEG direto no Google Drive.</p>
            </div>
          </div>

          <div class="bg-soft-bg/80 border border-soft-divider rounded-2xl p-3.5 flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
            <input type="file" id="admMlFotoArquivo" accept="image/*" multiple class="flex-1 text-xs text-soft-muted">
            <input type="text" id="admMlFotoSubpasta" placeholder="Subpasta/@ (opcional)" class="sm:w-44 rounded-xl border border-soft-border bg-white px-3 py-2 text-xs font-semibold text-soft-ink">
            <button type="button" data-ripple id="btnAdmMlUploadFoto" onclick="AdminMasterlist.enviarFotos()" class="btn-interactive btn-sheen bg-soft-pink hover:bg-soft-pink-hover text-white text-xs font-bold px-5 py-2.5 rounded-full shadow-soft-btn cursor-pointer shrink-0">
              Enviar Foto(s)
            </button>
          </div>

          <div id="admMlFotosGrid" class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            <div class="col-span-full py-6 text-center text-xs text-soft-muted">Carregando fotos...</div>
          </div>
        </div>
      </div>`;
  }

  function montarHtmlBlocos() {
    if (!cegAtual) return "";
    if (cegAtual.layoutCompativel === false) {
      return `<div class="bg-soft-yellow-soft border border-soft-yellow-border rounded-3xl p-6 text-center text-xs font-semibold text-soft-yellow-deep">${esc(cegAtual.avisoLayout)}</div>`;
    }

    const blocos = Array.isArray(cegAtual.blocos) ? cegAtual.blocos : [];
    const termo = norm(buscaParticipante);

    if (blocos.length === 0) {
      return `<div class="bg-white rounded-3xl border border-soft-border p-8 text-center text-xs text-soft-muted">Nenhum bloco de participantes localizado nesta aba.</div>`;
    }

    return blocos.map((bloco, bIdx) => {
      const linhasVisiveis = (bloco.linhas || []).filter(l => {
        if (!mostrarAbandonadas && l.abandonada) return false;
        if (termo && !norm(`${l.joiner} ${l.item}`).includes(termo)) return false;
        return true;
      });

      const colunas = bloco.colunas || [];
      const thExtras = colunas.map(col => `
        <th class="px-2.5 py-3 text-right whitespace-nowrap">${esc(col.titulo)}</th>
        ${col.hasPg ? `<th class="px-2.5 py-3 text-center whitespace-nowrap">Pg?</th>` : ``}
      `).join("");

      const trs = linhasVisiveis.map(l => {
        const lIdx = bloco.linhas.indexOf(l);
        const tdsExtras = colunas.map((col, cIdx) => {
          const vObj = (l.valores && l.valores[cIdx]) ? l.valores[cIdx] : { val: "", pago: false, hasPg: col.hasPg, pgCol: col.pgCol };
          const pgBtn = !col.hasPg ? "" : (
            !vObj.val
              ? `<span class="text-soft-faint text-[11px]">—</span>`
              : `<button
                  type="button"
                  id="admMlPg_${l.rowIndex}_${vObj.pgCol}"
                  onclick="AdminMasterlist.togglePagamento(${bIdx}, ${lIdx}, ${cIdx})"
                  title="Clique para alternar pago/pendente"
                  class="btn-interactive inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-full border cursor-pointer ${
                    vObj.pago
                      ? "bg-soft-mint-soft text-soft-mint-deep border-soft-mint-border hover:bg-soft-mint-pastel"
                      : "bg-soft-yellow-soft text-soft-yellow-deep border-soft-yellow-border hover:bg-soft-yellow-pastel"
                  }">${vObj.pago ? "✓ Pago" : "Pendente"}</button>`
          );

          return `
            <td class="px-2.5 py-2.5 text-right text-xs font-bold tabular-nums whitespace-nowrap ${vObj.val ? "text-soft-ink" : "text-soft-faint"}">${vObj.val ? esc(vObj.val) : "—"}</td>
            ${col.hasPg ? `<td class="px-2.5 py-2.5 text-center whitespace-nowrap">${pgBtn}</td>` : ``}
          `;
        }).join("");

        return `
          <tr class="ml-table-row border-b border-soft-divider last:border-b-0 ${l.abandonada ? "bg-rose-50/80 opacity-80" : ""}">
            <td class="px-3.5 py-2.5 text-xs font-bold text-soft-ink whitespace-nowrap">
              <div class="flex items-center gap-1.5">
                <span class="${l.abandonada ? "line-through text-rose-700" : ""}">${esc(l.joiner)}</span>
                ${l.abandonada ? `<span class="text-[9px] font-extrabold uppercase bg-rose-100 text-rose-700 border border-rose-300 px-1.5 py-0.5 rounded-full">Abandonada</span>` : ``}
              </div>
            </td>
            <td class="px-2.5 py-2.5 text-xs font-semibold text-soft-muted min-w-[140px]">${esc(l.item)}</td>
            ${tdsExtras}
            <td class="px-3 py-2.5 text-right whitespace-nowrap">
              <div class="inline-flex items-center gap-1">
                <button type="button" onclick="AdminMasterlist.abrirModalLinha(${bIdx}, ${lIdx})" class="text-[10px] font-bold bg-soft-blue-soft hover:bg-soft-blue-pastel/70 text-soft-blue-deep border border-soft-blue-border px-2.5 py-1 rounded-full cursor-pointer">Editar</button>
                <button type="button" onclick="AdminMasterlist.toggleAbandonada(${bIdx}, ${lIdx})" class="text-[10px] font-bold px-2.5 py-1 rounded-full border cursor-pointer ${
                  l.abandonada
                    ? "bg-soft-mint-soft text-soft-mint-deep border-soft-mint-border"
                    : "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100"
                }">${l.abandonada ? "Restaurar" : "Abandonar"}</button>
              </div>
            </td>
          </tr>`;
      }).join("");

      return `
        <div class="bg-white rounded-3xl border border-soft-border shadow-card overflow-hidden">
          <div class="px-5 py-3 bg-soft-blush/70 border-b border-soft-divider flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <h4 class="font-display text-sm font-semibold text-soft-pink-deep">${esc(bloco.tituloBloco || "Participantes")}</h4>
              <span class="text-[11px] font-bold text-soft-muted tabular-nums">(${linhasVisiveis.length})</span>
            </div>
            <button type="button" data-ripple onclick="AdminMasterlist.abrirModalLinha(${bIdx}, -1)" class="btn-interactive btn-sheen text-[11px] font-bold bg-soft-pink hover:bg-soft-pink-hover text-white px-3.5 py-1.5 rounded-full shadow-soft-btn cursor-pointer">
              + Adicionar participante
            </button>
          </div>
          <div class="overflow-x-auto custom-scroll">
            <table class="ml-table w-full text-left border-collapse">
              <thead>
                <tr class="bg-soft-bg border-b border-soft-divider text-[11px] font-bold uppercase tracking-wider text-soft-muted">
                  <th class="px-3.5 py-3 whitespace-nowrap">Joiner</th>
                  <th class="px-2.5 py-3 whitespace-nowrap">Item</th>
                  ${thExtras}
                  <th class="px-3 py-3 text-right whitespace-nowrap">Ações</th>
                </tr>
              </thead>
              <tbody>
                ${trs || `<tr><td colspan="${3 + colunas.length * 2}" class="p-6 text-center text-xs text-soft-muted">Nenhuma linha encontrada.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>`;
    }).join("");
  }

  /* ==========================================
     AÇÕES NA PLANILHA (Pg?, ABANDONAR, LINHA, CABEÇALHO)
     ========================================== */
  async function togglePagamento(bIdx, lIdx, cIdx) {
    if (!cegAtual) return;
    const bloco = cegAtual.blocos[bIdx];
    const linha = bloco?.linhas[lIdx];
    const vObj = linha?.valores[cIdx];
    const colInfo = bloco?.colunas[cIdx];
    if (!linha || !vObj || !vObj.hasPg || vObj.pgCol < 1) return;

    const novoEstado = !vObj.pago;
    const btn = document.getElementById(`admMlPg_${linha.rowIndex}_${vObj.pgCol}`);
    if (btn) { btn.disabled = true; btn.textContent = "..."; }

    try {
      const { url, token } = apiParaTipo(cegAtual.cegTipo);
      const res = await AdminPanel.postApi(url, {
        action: "adminMasterlistTogglePagamento",
        token,
        sheetId: cegAtual.sheetId,
        cegNome: cegAtual.cegNome,
        rowIndex: linha.rowIndex,
        pgCol: vObj.pgCol,
        pago: novoEstado,
        joiner: linha.joiner,
        colunaTitulo: colInfo?.titulo || ""
      });
      if (!res.sucesso) throw new Error(res.erro || "Erro ao atualizar pagamento.");

      vObj.pago = novoEstado;
      if (!linha.abandonada) {
        cegAtual.parcelasPagas += novoEstado ? 1 : -1;
      }
      limparCachePublicoNavegador();
      SoundFX.play("success");
      mostrarToast(novoEstado ? "Pagamento marcado na planilha!" : "Pagamento desmarcado.", "sucesso");
      renderizarPainelCeg();
      renderizarFotosAdmin();
    } catch (err) {
      SoundFX.play("error");
      mostrarToast("Erro: " + err.message, "erro");
      if (btn) { btn.disabled = false; btn.textContent = vObj.pago ? "✓ Pago" : "Pendente"; }
    }
  }

  function toggleAbandonada(bIdx, lIdx) {
    if (!cegAtual) return;
    const bloco = cegAtual.blocos[bIdx];
    const linha = bloco?.linhas[lIdx];
    if (!linha) return;

    const abandonar = !linha.abandonada;
    AdminPanel.pedirConfirmacao({
      titulo: abandonar ? "Marcar linha como abandonada?" : "Restaurar linha?",
      mensagem: abandonar
        ? `A célula de "${linha.joiner}" (linha #${linha.rowIndex}) receberá fundo vermelho (#980000) e deixará de aparecer na Masterlist pública e nas cobranças.`
        : `O fundo vermelho será removido da célula de "${linha.joiner}" (linha #${linha.rowIndex}) e ela voltará a ficar ativa.`,
      textoBotao: abandonar ? "Sim, marcar abandonada" : "Sim, restaurar",
      perigoso: abandonar,
      onConfirm: async () => {
        try {
          const { url, token } = apiParaTipo(cegAtual.cegTipo);
          const res = await AdminPanel.postApi(url, {
            action: "adminMasterlistToggleAbandonada",
            token,
            sheetId: cegAtual.sheetId,
            cegNome: cegAtual.cegNome,
            rowIndex: linha.rowIndex,
            colJoiner: bloco.colJoiner,
            abandonada: abandonar,
            joiner: linha.joiner
          });
          if (!res.sucesso) throw new Error(res.erro || "Erro ao alterar status.");
          limparCachePublicoNavegador();
          SoundFX.play("success");
          mostrarToast(abandonar ? "Linha marcada como abandonada." : "Linha restaurada!", "sucesso");
          await abrirCeg(cegAtual.cegTipo, cegAtual.sheetId, cegAtual.cegNome);
        } catch (err) {
          SoundFX.play("error");
          mostrarToast("Erro: " + err.message, "erro");
        }
      }
    });
  }

  function abrirModalLinha(bIdx, lIdx) {
    if (!cegAtual) return;
    const bloco = cegAtual.blocos[bIdx];
    if (!bloco) return;
    const ehEdicao = lIdx >= 0 && bloco.linhas[lIdx];
    const linha = ehEdicao ? bloco.linhas[lIdx] : null;

    editandoLinhaCtx = {
      bIdx,
      rowIndex: ehEdicao ? linha.rowIndex : -1,
      colJoiner: bloco.colJoiner,
      colItem: bloco.colItem,
      ultimaLinhaDados: bloco.ultimaLinhaDados,
      colunas: bloco.colunas
    };

    document.getElementById("admMlLinhaTitulo").textContent = ehEdicao ? `Editar Linha #${linha.rowIndex}` : "Adicionar Participante";
    document.getElementById("admMlLinhaSub").textContent = `${cegAtual.cegNome}${bloco.tituloBloco ? " — " + bloco.tituloBloco : ""}`;
    document.getElementById("admMlLinhaJoiner").value = ehEdicao ? linha.joiner : "";
    document.getElementById("admMlLinhaItem").value = ehEdicao ? (linha.item === "—" ? "" : linha.item) : "";

    const wrapVals = document.getElementById("admMlLinhaValoresWrap");
    wrapVals.innerHTML = bloco.colunas.map((col, idx) => {
      const valAtual = ehEdicao && linha.valores[idx] ? linha.valores[idx].val : "";
      return `
        <div>
          <label class="block text-[11px] font-bold text-soft-ink mb-1">${esc(col.titulo)}</label>
          <input type="text" data-val-col="${col.valCol}" value="${esc(valAtual)}" placeholder="Ex: R$ 45,00" class="adm-ml-val-input w-full rounded-2xl border border-soft-border bg-soft-bg focus:bg-white focus:border-soft-pink focus:outline-none px-3 py-2 text-xs font-bold text-soft-ink">
        </div>`;
    }).join("");

    document.getElementById("admMlLinhaErro").classList.add("hidden");
    abrirModalSuave("modalAdminMlLinha");
  }

  async function salvarModalLinha(evt) {
    if (evt) evt.preventDefault();
    if (!cegAtual || !editandoLinhaCtx) return;

    const joiner = (document.getElementById("admMlLinhaJoiner").value || "").trim();
    const item = (document.getElementById("admMlLinhaItem").value || "").trim();
    const errEl = document.getElementById("admMlLinhaErro");
    const btn = document.getElementById("btnAdmMlSalvarLinha");

    if (!joiner) {
      errEl.textContent = "Informe o nome/@ da joiner.";
      errEl.classList.remove("hidden");
      return;
    }

    const valores = Array.from(document.querySelectorAll("#admMlLinhaValoresWrap .adm-ml-val-input")).map(inp => ({
      valCol: parseInt(inp.getAttribute("data-val-col"), 10),
      val: inp.value.trim()
    }));

    btn.disabled = true;
    btn.textContent = "Salvando...";
    errEl.classList.add("hidden");

    try {
      const { url, token } = apiParaTipo(cegAtual.cegTipo);
      const res = await AdminPanel.postApi(url, {
        action: "adminMasterlistSalvarLinha",
        token,
        sheetId: cegAtual.sheetId,
        cegNome: cegAtual.cegNome,
        rowIndex: editandoLinhaCtx.rowIndex,
        colJoiner: editandoLinhaCtx.colJoiner,
        colItem: editandoLinhaCtx.colItem,
        ultimaLinhaDados: editandoLinhaCtx.ultimaLinhaDados,
        joiner,
        item,
        valores
      });
      if (!res.sucesso) throw new Error(res.erro || "Erro ao salvar linha.");

      limparCachePublicoNavegador();
      SoundFX.play("success");
      fecharModalSuave("modalAdminMlLinha");
      mostrarToast(editandoLinhaCtx.rowIndex > 0 ? "Linha atualizada na planilha!" : "Participante adicionado!", "sucesso");
      await abrirCeg(cegAtual.cegTipo, cegAtual.sheetId, cegAtual.cegNome);
    } catch (err) {
      SoundFX.play("error");
      errEl.textContent = err.message;
      errEl.classList.remove("hidden");
    } finally {
      btn.disabled = false;
      btn.textContent = "Salvar na planilha";
    }
  }

  function abrirModalCabecalho() {
    if (!cegAtual || !cegAtual.metaCells) return;
    const mc = cegAtual.metaCells;

    document.getElementById("admMlCabSub").textContent = cegAtual.cegNome;
    const camposDef = [
      { key: "status", label: "Status da CEG", val: cegAtual.status || "", cell: mc.status },
      { key: "prazoItem", label: "Prazo dos itens", val: cegAtual.prazos?.item || "", cell: mc.prazoItem },
      { key: "prazoFrete", label: "Prazo do frete", val: cegAtual.prazos?.frete || "", cell: mc.prazoFrete },
      { key: "prazoTaxa", label: "Prazo da Taxa RF", val: cegAtual.prazos?.taxa || "", cell: mc.prazoTaxa },
      { key: "dataChegada", label: "Data de chegada (Chegou dia)", val: cegAtual.dataChegada || "", cell: mc.dataChegada },
      { key: "prazoEnvio", label: "Prazo para solicitar envio", val: cegAtual.prazoEnvio || "", cell: mc.prazoEnvio }
    ];

    const wrap = document.getElementById("admMlCabCamposWrap");
    wrap.innerHTML = camposDef.map(f => {
      if (!f.cell) {
        return `
          <div class="opacity-60">
            <label class="block text-[11px] font-bold text-soft-muted mb-1">${esc(f.label)} <span class="font-normal">(não presente nesta aba)</span></label>
            <input type="text" disabled value="—" class="w-full rounded-2xl border border-soft-divider bg-soft-bg px-3.5 py-2 text-xs text-soft-faint cursor-not-allowed">
          </div>`;
      }
      return `
        <div>
          <label class="block text-[11px] font-bold text-soft-ink mb-1">${esc(f.label)}</label>
          <input
            type="text"
            class="adm-ml-cab-input w-full rounded-2xl border border-soft-border bg-soft-bg focus:bg-white focus:border-soft-lilac focus:outline-none px-3.5 py-2 text-xs font-semibold text-soft-ink"
            data-label="${esc(f.label)}"
            data-row="${f.cell.row}"
            data-col="${f.cell.col}"
            data-prefixo="${esc(f.cell.prefixo || "")}"
            value="${esc(f.val)}">
        </div>`;
    }).join("");

    document.getElementById("admMlCabErro").classList.add("hidden");
    abrirModalSuave("modalAdminMlCabecalho");
  }

  async function salvarModalCabecalho(evt) {
    if (evt) evt.preventDefault();
    if (!cegAtual) return;

    const btn = document.getElementById("btnAdmMlSalvarCab");
    const errEl = document.getElementById("admMlCabErro");
    const campos = Array.from(document.querySelectorAll("#admMlCabCamposWrap .adm-ml-cab-input")).map(inp => ({
      label: inp.getAttribute("data-label"),
      row: parseInt(inp.getAttribute("data-row"), 10),
      col: parseInt(inp.getAttribute("data-col"), 10),
      prefixo: inp.getAttribute("data-prefixo") || "",
      valor: inp.value.trim()
    }));

    btn.disabled = true;
    btn.textContent = "Salvando...";
    errEl.classList.add("hidden");

    try {
      const { url, token } = apiParaTipo(cegAtual.cegTipo);
      const res = await AdminPanel.postApi(url, {
        action: "adminMasterlistAtualizarCabecalho",
        token,
        sheetId: cegAtual.sheetId,
        cegNome: cegAtual.cegNome,
        campos
      });
      if (!res.sucesso) throw new Error(res.erro || "Erro ao salvar cabeçalho.");

      limparCachePublicoNavegador();
      SoundFX.play("success");
      fecharModalSuave("modalAdminMlCabecalho");
      mostrarToast("Status e prazos atualizados na planilha!", "sucesso");
      await carregarIndice(true);
    } catch (err) {
      SoundFX.play("error");
      errEl.textContent = err.message;
      errEl.classList.remove("hidden");
    } finally {
      btn.disabled = false;
      btn.textContent = "Salvar cabeçalho";
    }
  }

  /* ==========================================
     GESTÃO INTEGRADA DE FOTOS DO SET
     ========================================== */
  function renderizarFotosAdmin() {
    const grid = document.getElementById("admMlFotosGrid");
    if (!grid) return;

    if (!fotosAtual || fotosAtual.length === 0) {
      grid.innerHTML = `<div class="col-span-full p-6 text-center text-xs text-soft-muted bg-soft-bg rounded-2xl border border-soft-divider">Nenhuma foto cadastrada ainda nesta CEG.</div>`;
      return;
    }

    grid.innerHTML = fotosAtual.map((f, idx) => `
      <div class="bg-soft-bg/60 rounded-2xl border border-soft-border p-3 flex flex-col gap-2">
        <button type="button" onclick="AdminMasterlist.ampliarFoto(${idx}, this.querySelector('img'))" class="block w-full overflow-hidden rounded-xl bg-white border border-soft-divider cursor-zoom-in">
          <img src="${esc(f.url)}" alt="${esc(f.nome)}" class="w-full h-36 object-cover">
        </button>
        <p class="text-xs font-bold text-soft-ink truncate" title="${esc(f.nome)}">${esc(f.nome)}</p>
        ${f.subpasta ? `<span class="text-[10px] font-bold text-soft-lilac-deep bg-soft-lilac-soft px-2 py-0.5 rounded-full self-start">${esc(f.subpasta)}</span>` : ``}
        <div class="flex gap-1.5 pt-1">
          <button type="button" onclick="AdminMasterlist.renomearFoto('${f.id}', '${String(f.nome).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}')" class="flex-1 text-[11px] font-bold bg-soft-blue-soft text-soft-blue-deep py-1.5 rounded-xl cursor-pointer">Renomear</button>
          <button type="button" onclick="AdminMasterlist.excluirFoto('${f.id}', '${String(f.nome).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}')" class="flex-1 text-[11px] font-bold bg-soft-pink-soft text-soft-pink-deep py-1.5 rounded-xl cursor-pointer">Excluir</button>
        </div>
      </div>`).join("");
  }

  function ampliarFoto(idx, imgEl) {
    if (!fotosAtual || !fotosAtual.length) return;
    if (typeof abrirLightbox === "function") {
      abrirLightbox(fotosAtual.map(f => ({ url: f.url, nome: f.nome })), idx, imgEl);
    }
  }

  async function enviarFotos() {
    if (!cegAtual) return;
    const input = document.getElementById("admMlFotoArquivo");
    const subInput = document.getElementById("admMlFotoSubpasta");
    const btn = document.getElementById("btnAdmMlUploadFoto");

    if (!input?.files || input.files.length === 0) {
      mostrarToast("Escolha pelo menos uma foto.", "aviso");
      return;
    }

    btn.disabled = true;
    btn.textContent = "Enviando...";
    try {
      const { url, token } = apiParaTipo(cegAtual.cegTipo);
      for (const file of Array.from(input.files)) {
        const base64 = await AdminPanel.lerArquivoBase64(file);
        const res = await AdminPanel.postApi(url, {
          action: "adminUploadFotoCeg",
          token,
          ceg: cegAtual.cegNome,
          userSubpasta: (subInput?.value || "").trim(),
          fileName: file.name,
          mimeType: file.type || "image/jpeg",
          base64
        });
        if (!res.sucesso) throw new Error(res.erro || "Erro no upload.");
      }

      input.value = "";
      if (subInput) subInput.value = "";
      SoundFX.play("success");
      mostrarToast("Foto(s) adicionada(s) ao Drive com sucesso!", "sucesso");

      const resFotos = await AdminPanel.postApi(url, { action: "adminListarFotosCeg", token, ceg: cegAtual.cegNome });
      fotosAtual = resFotos.fotos || [];
      renderizarFotosAdmin();
    } catch (err) {
      SoundFX.play("error");
      mostrarToast("Erro ao enviar foto: " + err.message, "erro");
    } finally {
      btn.disabled = false;
      btn.textContent = "Enviar Foto(s)";
    }
  }

  async function renomearFoto(fileId, nomeAtual) {
    if (!cegAtual) return;
    const novo = prompt("Novo nome para o arquivo:", nomeAtual);
    if (!novo || novo.trim() === nomeAtual) return;
    try {
      const { url, token } = apiParaTipo(cegAtual.cegTipo);
      await AdminPanel.postApi(url, { action: "adminRenomearFoto", token, fileId, novoNome: novo.trim() });
      SoundFX.play("success");
      mostrarToast("Foto renomeada!", "sucesso");
      const resFotos = await AdminPanel.postApi(url, { action: "adminListarFotosCeg", token, ceg: cegAtual.cegNome });
      fotosAtual = resFotos.fotos || [];
      renderizarFotosAdmin();
    } catch (err) {
      mostrarToast("Erro ao renomear: " + err.message, "erro");
    }
  }

  function excluirFoto(fileId, nome) {
    if (!cegAtual) return;
    AdminPanel.pedirConfirmacao({
      titulo: "Excluir foto?",
      mensagem: `A foto "${nome}" será enviada para a lixeira do Google Drive.`,
      textoBotao: "Excluir foto",
      perigoso: true,
      onConfirm: async () => {
        try {
          const { url, token } = apiParaTipo(cegAtual.cegTipo);
          await AdminPanel.postApi(url, { action: "adminExcluirFoto", token, fileId });
          SoundFX.play("click");
          mostrarToast("Foto excluída.", "aviso");
          const resFotos = await AdminPanel.postApi(url, { action: "adminListarFotosCeg", token, ceg: cegAtual.cegNome });
          fotosAtual = resFotos.fotos || [];
          renderizarFotosAdmin();
        } catch (err) {
          mostrarToast("Erro ao excluir: " + err.message, "erro");
        }
      }
    });
  }

  return {
    inicializar,
    carregarIndice,
    filtrarTipo,
    filtrarStatus,
    selecionarDropdown,
    abrirCeg,
    atualizarBusca,
    alternarMostrarAbandonadas,
    togglePagamento,
    toggleAbandonada,
    abrirModalLinha,
    salvarModalLinha,
    abrirModalCabecalho,
    salvarModalCabecalho,
    enviarFotos,
    renomearFoto,
    excluirFoto,
    ampliarFoto
  };
})();
