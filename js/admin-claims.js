/* ==========================================
   BIGHUG CEGs — PAINEL ADMINISTRATIVO DE CLAIMS (v2)
   Arquivo: js/admin-claims.js
   - Cadastro e edição de sets com campo obrigatório "Quantidade de números disponíveis"
   - Exclusão lógica segura (botão "Excluir Claim" com confirmação explícita e aviso de solicitações)
   - Seção dedicada "Excluídos / Arquivados" para consulta de dados e histórico
   - Visualização separada:
     1) Histórico de solicitações (ordem cronológica + horário em hr/min/seg + duplicados "(5 ❌)")
     2) Claims consolidadas (por usuário, preservando ordem cronológica de conquista)
   - NÃO altera planilhas oficiais de CEGs
   ========================================== */
const AdminClaims = (() => {
  let setsCache = [];
  let setsExcluidosCache = [];
  let abaListaSets = "ativos"; // 'ativos' | 'excluidos'
  let setEditandoId = "";
  let fotosExistentesEdicao = [];
  let setVisualizandoId = "";
  let dadosSolicitacoes = null;
  let subAbaVisualizacao = "historico"; // 'historico' | 'consolidadas'

  function escaparHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatarListaComE(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return "";
    if (arr.length === 1) return arr[0];
    if (arr.length === 2) return `${arr[0]} e ${arr[1]}`;
    return `${arr.slice(0, -1).join(", ")} e ${arr[arr.length - 1]}`;
  }

  function formatarHorarioEnvioHMS(dataHoraTexto, timestampMs) {
    const raw = String(dataHoraTexto || "").trim();
    const mFull = raw.match(/(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2}:\d{2})/);
    if (mFull) {
      return { data: mFull[1], hora: mFull[2], completo: `${mFull[1]} às ${mFull[2]}` };
    }
    const mHora = raw.match(/(\d{2}:\d{2}:\d{2})/);
    if (mHora) {
      return { data: "", hora: mHora[1], completo: mHora[1] };
    }
    if (timestampMs) {
      try {
        const dt = new Date(Number(timestampMs));
        const d = dt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
        const h = dt.toLocaleTimeString("pt-BR", {
          timeZone: "America/Sao_Paulo",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false
        });
        return { data: d, hora: h, completo: `${d} às ${h}` };
      } catch (e) {}
    }
    return { data: "", hora: raw || "—", completo: raw || "—" };
  }

  function formatarItensHistoricoHtml(itens) {
    if (!Array.isArray(itens) || itens.length === 0) return "—";
    const partes = itens.map(it => {
      if (it.duplicado) {
        const tip = it.donoAnterior
          ? (it.duplicadoProprio
              ? `O próprio usuário já conquistou este número na solicitação #${it.donoAnterior.ordemChegada}`
              : `Conquistado primeiro por ${it.donoAnterior.nome} (@${it.donoAnterior.handleOficial}) na posição #${it.donoAnterior.ordemChegada}`)
          : "Número já solicitado anteriormente";
        return `<span title="${escaparHtml(tip)}" class="inline-flex items-center font-extrabold text-[#CE1614] bg-[#FFF0F0] border border-[#F3B8B7] px-1.5 py-0.5 rounded-lg">(${escaparHtml(it.numero)} ❌)</span>`;
      }
      const vagaTag = (it.totalVagas && it.totalVagas > 1) ? `<sup class="text-[9px] font-bold text-soft-blue-deep ml-0.5">${it.vaga}/${it.totalVagas}</sup>` : ``;
      return `<strong class="text-soft-ink">${escaparHtml(it.numero)}${vagaTag}</strong>`;
    });
    if (partes.length === 1) return partes[0];
    if (partes.length === 2) return `${partes[0]} e ${partes[1]}`;
    return `${partes.slice(0, -1).join(", ")} e ${partes[partes.length - 1]}`;
  }

  function badgeStatus(st) {
    const mapa = {
      "Agendado": "bg-soft-yellow-soft text-soft-yellow-deep border-soft-yellow-border",
      "Aberto": "bg-soft-mint-soft text-soft-mint-deep border-soft-mint-border",
      "Encerrado": "bg-soft-bg text-soft-muted border-soft-border",
      "Cancelado": "bg-soft-pink-soft text-soft-pink-deep border-soft-pink-border",
      "Excluido": "bg-soft-bg text-soft-faint border-soft-border"
    };
    const label = st === "Excluido" ? "Excluído / Arquivado" : st;
    return `<span class="text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${mapa[st] || mapa["Encerrado"]}">${escaparHtml(label)}</span>`;
  }

  async function inicializar() {
    await carregarSets();
  }

  async function carregarSets() {
    const listaEl = document.getElementById("admClaimsListaSets");
    if (!listaEl) return;
    listaEl.innerHTML = `<div class="adm-card text-center py-8 text-xs font-semibold text-soft-muted">Carregando sets de Claims...</div>`;

    try {
      const res = await AdminPanel.postApi(API_URL_INTER, {
        action: "adminClaimsListarSets",
        token: AdminPanel.getTokenInter()
      });
      setsCache = Array.isArray(res.sets) ? res.sets : [];
      setsExcluidosCache = Array.isArray(res.setsExcluidos) ? res.setsExcluidos : [];
      atualizarBotoesListaSets();
      renderizarListaSets();
      if (setVisualizandoId) {
        await carregarSolicitacoesSet(setVisualizandoId);
      }
    } catch (err) {
      if (err.message !== "Sessão expirada") {
        listaEl.innerHTML = `<div class="adm-card text-center py-6 text-xs font-bold text-soft-pink-deep">Erro: ${escaparHtml(err.message)}</div>`;
      }
    }
  }

  function trocarAbaListaSets(aba) {
    SoundFX.play("filter");
    abaListaSets = aba === "excluidos" ? "excluidos" : "ativos";
    atualizarBotoesListaSets();
    renderizarListaSets();
  }

  function atualizarBotoesListaSets() {
    const bAt = document.getElementById("admClaimListaTab-ativos");
    const bEx = document.getElementById("admClaimListaTab-excluidos");
    if (bAt) {
      const ativo = abaListaSets === "ativos";
      bAt.className = ativo
        ? "text-xs font-bold px-3.5 py-1.5 rounded-full bg-soft-pink text-white shadow-soft-btn cursor-pointer inline-flex items-center gap-1.5"
        : "text-xs font-bold px-3.5 py-1.5 rounded-full bg-soft-bg text-soft-muted hover:bg-soft-pink-soft border border-soft-border cursor-pointer inline-flex items-center gap-1.5";
      bAt.innerHTML = `<span>Sets ativos</span><span class="text-[10px] px-1.5 py-0.5 rounded-full ${ativo ? "bg-white/25 text-white" : "bg-white text-soft-muted border border-soft-border"} tabular-nums">${setsCache.length}</span>`;
    }
    if (bEx) {
      const ativo = abaListaSets === "excluidos";
      bEx.className = ativo
        ? "text-xs font-bold px-3.5 py-1.5 rounded-full bg-soft-ink text-white cursor-pointer inline-flex items-center gap-1.5"
        : "text-xs font-bold px-3.5 py-1.5 rounded-full bg-soft-bg text-soft-muted hover:bg-soft-border/40 border border-soft-border cursor-pointer inline-flex items-center gap-1.5";
      bEx.innerHTML = `<span>Excluídos / Arquivados</span><span class="text-[10px] px-1.5 py-0.5 rounded-full ${ativo ? "bg-white/25 text-white" : "bg-white text-soft-muted border border-soft-border"} tabular-nums">${setsExcluidosCache.length}</span>`;
    }
  }

  function renderizarListaSets() {
    const listaEl = document.getElementById("admClaimsListaSets");
    if (!listaEl) return;

    const ehExcluidos = abaListaSets === "excluidos";
    const lista = ehExcluidos ? setsExcluidosCache : setsCache;

    if (lista.length === 0) {
      listaEl.innerHTML = `<div class="adm-card text-center py-8 text-xs font-semibold text-soft-muted">${
        ehExcluidos
          ? "Nenhum set excluído/arquivado."
          : "Nenhum set de Claim cadastrado ainda. Use o formulário acima para criar o primeiro!"
      }</div>`;
      return;
    }

    listaEl.innerHTML = lista.map(s => {
      const capa = (!ehExcluidos && s.fotos && s.fotos.length > 0) ? s.fotos[0].url : "";
      const selecionado = setVisualizandoId === s.setId;
      const qtdNums = Number(s.quantidadeNumeros) || 0;

      const badgeQtd = qtdNums > 0
        ? `<span class="text-[10px] font-bold text-soft-blue-deep bg-soft-blue-soft border border-soft-blue-border px-2 py-0.5 rounded-full tabular-nums">1 a ${qtdNums}</span>`
        : `<span class="text-[10px] font-bold text-[#CE1614] bg-[#FFF0F0] border border-[#F3B8B7] px-2 py-0.5 rounded-full">⚠️ Configurar quantidade</span>`;

      return `
        <div class="adm-card ${selecionado ? "ring-2 ring-soft-pink-pastel border-soft-pink" : ""} space-y-3">
          <div class="flex flex-col sm:flex-row gap-3.5 items-start">
            ${capa ? `<img src="${escaparHtml(capa)}" alt="${escaparHtml(s.nome)}" class="w-full sm:w-24 h-24 rounded-2xl object-cover border border-soft-border shrink-0">` : ``}
            <div class="flex-1 min-w-0 space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-display text-sm font-semibold text-soft-ink">${escaparHtml(s.nome)}</span>
                ${badgeStatus(s.statusEfetivo)}
                ${badgeQtd}
                ${s.vagasExtrasTexto ? `<span class="text-[10px] font-bold text-soft-mint-deep bg-soft-mint-soft border border-soft-mint-border px-2 py-0.5 rounded-full">Repetidos: ${escaparHtml(s.vagasExtrasTexto)}</span>` : ``}
                <span class="text-[10px] font-bold text-soft-lilac-deep bg-soft-lilac-soft border border-soft-lilac-border px-2 py-0.5 rounded-full tabular-nums">${Number(s.totalSolicitacoes) || 0} solicitações</span>
              </div>
              <p class="text-[11px] font-semibold text-soft-muted">Abertura: <strong class="text-soft-ink">${escaparHtml(s.aberturaTexto)}</strong> (Brasília) • ID: ${escaparHtml(s.setId)}</p>
              ${ehExcluidos ? `<p class="text-[11px] font-semibold text-soft-faint">Excluído em <strong>${escaparHtml(s.excluidoEm || "—")}</strong> por <strong>${escaparHtml(s.excluidoPor || "Staff")}</strong></p>` : ``}
              ${s.descricao ? `<p class="text-xs text-soft-faint line-clamp-2">${escaparHtml(s.descricao)}</p>` : ``}
            </div>
          </div>

          <div class="pt-2.5 border-t border-soft-divider flex flex-wrap gap-1.5">
            <button type="button" onclick="AdminClaims.abrirSolicitacoes('${s.setId}')" class="adm-btn-primary !py-1.5 !px-3.5 !text-[11px]">
              ${ehExcluidos ? `Consultar histórico (${Number(s.totalSolicitacoes) || 0})` : `Ver solicitações (${Number(s.totalSolicitacoes) || 0})`}
            </button>
            ${!ehExcluidos ? `
              <button type="button" onclick="AdminClaims.prepararEdicaoSet('${s.setId}')" class="adm-btn-ghost !py-1.5 !px-3 !text-[11px]">
                Editar set
              </button>
              ${s.statusEfetivo !== "Encerrado" && s.statusEfetivo !== "Cancelado" ? `
                <button type="button" onclick="AdminClaims.alterarStatusSet('${s.setId}', 'Encerrado')" class="adm-btn-ghost !py-1.5 !px-3 !text-[11px]">
                  Encerrar
                </button>
                <button type="button" onclick="AdminClaims.alterarStatusSet('${s.setId}', 'Cancelado')" class="text-[11px] font-bold bg-soft-yellow-soft text-soft-yellow-deep border border-soft-yellow-border px-3 py-1.5 rounded-xl cursor-pointer">
                  Cancelar
                </button>` : `
                <button type="button" onclick="AdminClaims.alterarStatusSet('${s.setId}', 'Aberto')" class="text-[11px] font-bold bg-soft-mint-soft text-soft-mint-deep px-3 py-1.5 rounded-xl cursor-pointer">
                  Reabrir
                </button>`}
              <button type="button" onclick="AdminClaims.confirmarExcluirSet('${s.setId}')" class="text-[11px] font-bold bg-[#FFF0F0] text-[#CE1614] border border-[#F3B8B7] px-3 py-1.5 rounded-xl cursor-pointer ml-auto">
                Excluir Claim
              </button>` : ``}
          </div>
        </div>`;
    }).join("");
  }

  function limparFormSet() {
    setEditandoId = "";
    fotosExistentesEdicao = [];
    document.getElementById("admClaimSetId").value = "";
    document.getElementById("admClaimNome").value = "";
    document.getElementById("admClaimQtd").value = "";
    const vEl = document.getElementById("admClaimVagasExtras");
    if (vEl) vEl.value = "";
    document.getElementById("admClaimDesc").value = "";
    document.getElementById("admClaimData").value = "";
    document.getElementById("admClaimHora").value = "19:00";
    document.getElementById("admClaimStatus").value = "Agendado";
    document.getElementById("admClaimFotos").value = "";
    const prevEl = document.getElementById("admClaimFotosExistentes");
    if (prevEl) { prevEl.innerHTML = ""; prevEl.classList.add("hidden"); }
    const btn = document.getElementById("btnAdmClaimSalvarSet");
    if (btn) btn.textContent = "Criar Set de Claim";
  }

  function prepararEdicaoSet(setId) {
    const s = setsCache.find(x => x.setId === setId);
    if (!s) return;
    SoundFX.play("click");
    setEditandoId = s.setId;
    fotosExistentesEdicao = Array.isArray(s.fotos) ? s.fotos.slice() : [];

    document.getElementById("admClaimSetId").value = s.setId;
    document.getElementById("admClaimNome").value = s.nome || "";
    document.getElementById("admClaimQtd").value = s.quantidadeNumeros > 0 ? String(s.quantidadeNumeros) : "";
    const vEl = document.getElementById("admClaimVagasExtras");
    if (vEl) vEl.value = s.vagasExtrasTexto || "";
    document.getElementById("admClaimDesc").value = s.descricao || "";
    document.getElementById("admClaimStatus").value = s.statusManual || "Agendado";
    document.getElementById("admClaimFotos").value = "";

    const mIso = String(s.aberturaIso || "").match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
    if (mIso) {
      document.getElementById("admClaimData").value = mIso[1];
      document.getElementById("admClaimHora").value = mIso[2];
    }

    renderizarFotosExistentesForm();
    const btn = document.getElementById("btnAdmClaimSalvarSet");
    if (btn) btn.textContent = "Salvar Alterações do Set";
    document.getElementById("admClaimFormCard")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function removerFotoExistenteForm(fileId) {
    fotosExistentesEdicao = fotosExistentesEdicao.filter(f => f.fileId !== fileId);
    renderizarFotosExistentesForm();
  }

  function renderizarFotosExistentesForm() {
    const prevEl = document.getElementById("admClaimFotosExistentes");
    if (!prevEl) return;
    if (fotosExistentesEdicao.length === 0) {
      prevEl.innerHTML = "";
      prevEl.classList.add("hidden");
      return;
    }
    prevEl.classList.remove("hidden");
    prevEl.innerHTML = fotosExistentesEdicao.map(f => `
      <div class="relative w-16 h-16 rounded-xl overflow-hidden border border-soft-border bg-soft-bg shrink-0">
        <img src="${escaparHtml(f.url)}" alt="${escaparHtml(f.nome)}" class="w-full h-full object-cover">
        <button type="button" onclick="AdminClaims.removerFotoExistenteForm('${f.fileId}')" title="Remover foto" class="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/70 text-white text-[10px] font-bold flex items-center justify-center cursor-pointer">✕</button>
      </div>`).join("");
  }

  async function salvarSet(evt) {
    if (evt) evt.preventDefault();
    const setId = document.getElementById("admClaimSetId").value;
    const nome = (document.getElementById("admClaimNome").value || "").trim();
    const quantidadeNumeros = parseInt(document.getElementById("admClaimQtd").value, 10);
    const vagasExtras = (document.getElementById("admClaimVagasExtras")?.value || "").trim();
    const descricao = (document.getElementById("admClaimDesc").value || "").trim();
    const dataAbertura = document.getElementById("admClaimData").value;
    const horaAbertura = document.getElementById("admClaimHora").value;
    const statusManual = document.getElementById("admClaimStatus").value || "Agendado";
    const fotosInput = document.getElementById("admClaimFotos");
    const btn = document.getElementById("btnAdmClaimSalvarSet");

    if (!nome || !dataAbertura || !horaAbertura) {
      mostrarToast("Preencha o nome do set, a data e o horário de abertura.", "aviso");
      return;
    }
    if (isNaN(quantidadeNumeros) || quantidadeNumeros < 1) {
      mostrarToast("Informe uma quantidade válida de números disponíveis (a partir de 1).", "aviso");
      document.getElementById("admClaimQtd")?.focus();
      return;
    }

    if (btn) { btn.disabled = true; btn.textContent = "Salvando..."; }
    try {
      const novasFotos = [];
      if (fotosInput && fotosInput.files && fotosInput.files.length > 0) {
        for (const f of Array.from(fotosInput.files)) {
          const base64 = await AdminPanel.lerArquivoBase64(f);
          novasFotos.push({ fileName: f.name, mimeType: f.type || "image/jpeg", base64 });
        }
      }

      const payload = {
        action: "adminClaimsSalvarSet",
        token: AdminPanel.getTokenInter(),
        setId,
        nome,
        quantidadeNumeros,
        vagasExtras,
        descricao,
        dataAbertura,
        horaAbertura,
        statusManual,
        novasFotos
      };
      if (setId) {
        payload.fotosManterIds = fotosExistentesEdicao.map(f => f.fileId);
      }

      const res = await AdminPanel.postApi(API_URL_INTER, payload);
      if (!res.sucesso) throw new Error(res.erro || "Erro ao salvar set.");

      setsCache = res.sets || [];
      setsExcluidosCache = res.setsExcluidos || setsExcluidosCache;
      limparFormSet();
      atualizarBotoesListaSets();
      renderizarListaSets();
      SoundFX.play("success");
      mostrarToast(setId ? "Set atualizado com sucesso!" : "Set de Claim criado com sucesso!", "sucesso");
    } catch (err) {
      SoundFX.play("error");
      mostrarToast(err.message, "erro");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = setEditandoId ? "Salvar Alterações do Set" : "Criar Set de Claim";
      }
    }
  }

  function alterarStatusSet(setId, novoStatus) {
    const s = setsCache.find(x => x.setId === setId);
    if (!s) return;
    AdminPanel.pedirConfirmacao({
      titulo: `Alterar status para ${novoStatus}?`,
      mensagem: `O set "${s.nome}" será marcado como ${novoStatus}.`,
      textoBotao: `Confirmar (${novoStatus})`,
      perigoso: novoStatus === "Cancelado" || novoStatus === "Encerrado",
      onConfirm: async () => {
        try {
          const res = await AdminPanel.postApi(API_URL_INTER, {
            action: "adminClaimsAlterarStatusSet",
            token: AdminPanel.getTokenInter(),
            setId,
            status: novoStatus
          });
          if (!res.sucesso) throw new Error(res.erro);
          setsCache = res.sets || [];
          setsExcluidosCache = res.setsExcluidos || setsExcluidosCache;
          atualizarBotoesListaSets();
          renderizarListaSets();
          SoundFX.play("success");
          mostrarToast(`Status alterado para ${novoStatus}.`, "sucesso");
        } catch (err) {
          SoundFX.play("error");
          mostrarToast("Erro: " + err.message, "erro");
        }
      }
    });
  }

  function confirmarExcluirSet(setId) {
    const s = setsCache.find(x => x.setId === setId);
    if (!s) return;
    const qtdSol = Number(s.totalSolicitacoes) || 0;
    const avisoSol = qtdSol > 0
      ? ` Atenção: este set já possui ${qtdSol} solicitação(ões) registrada(s). O histórico será preservado na seção Excluídos/Arquivados para auditoria, mas o set sairá da área pública e suas fotos serão movidas para a lixeira do Drive.`
      : ` O set sairá imediatamente da área pública, ficará arquivado para auditoria e suas fotos serão movidas para a lixeira do Drive.`;

    AdminPanel.pedirConfirmacao({
      titulo: `Excluir Claim "${s.nome}"?`,
      mensagem: `Tem certeza que deseja excluir o set "${s.nome}"?${avisoSol}`,
      textoBotao: "Sim, excluir Claim",
      perigoso: true,
      onConfirm: async () => {
        try {
          const res = await AdminPanel.postApi(API_URL_INTER, {
            action: "adminClaimsExcluirSet",
            token: AdminPanel.getTokenInter(),
            setId
          });
          if (!res.sucesso) throw new Error(res.erro || "Erro ao excluir set.");
          setsCache = res.sets || [];
          setsExcluidosCache = res.setsExcluidos || [];
          if (setEditandoId === setId) limparFormSet();
          atualizarBotoesListaSets();
          renderizarListaSets();
          SoundFX.play("success");
          if (Array.isArray(res.falhasDrive) && res.falhasDrive.length > 0) {
            mostrarToast("Set excluído do site, mas houve falha parcial ao limpar fotos no Drive (registrado no histórico).", "aviso");
          } else {
            mostrarToast(`Set "${s.nome}" excluído da área pública e arquivado com segurança.`, "sucesso");
          }
        } catch (err) {
          SoundFX.play("error");
          mostrarToast("Erro ao excluir: " + err.message, "erro");
        }
      }
    });
  }

  /* ==========================================
     VISUALIZAÇÃO DE SOLICITAÇÕES (HISTÓRICO vs. CONSOLIDADAS)
     ========================================== */
  async function abrirSolicitacoes(setId) {
    SoundFX.play("click");
    setVisualizandoId = setId;
    renderizarListaSets();
    const wrap = document.getElementById("admClaimsSolicitacoesWrap");
    if (wrap) wrap.classList.remove("hidden");
    await carregarSolicitacoesSet(setId);
    wrap?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function carregarSolicitacoesSet(setId) {
    const corpo = document.getElementById("admClaimsSolicitacoesCorpo");
    if (!corpo) return;
    corpo.innerHTML = `<div class="py-8 text-center text-xs font-semibold text-soft-muted">Carregando solicitações em ordem cronológica...</div>`;

    try {
      const res = await AdminPanel.postApi(API_URL_INTER, {
        action: "adminClaimsObterSolicitacoes",
        token: AdminPanel.getTokenInter(),
        setId
      });
      if (!res.sucesso) throw new Error(res.erro || "Erro ao carregar solicitações.");
      dadosSolicitacoes = res;
      renderizarPainelSolicitacoes();
    } catch (err) {
      corpo.innerHTML = `<div class="py-6 text-center text-xs font-bold text-soft-pink-deep">Erro: ${escaparHtml(err.message)}</div>`;
    }
  }

  function trocarSubAba(aba) {
    SoundFX.play("filter");
    subAbaVisualizacao = aba === "consolidadas" ? "consolidadas" : "historico";
    renderizarPainelSolicitacoes();
  }

  function copiarConsolidado(idx) {
    if (!dadosSolicitacoes || !dadosSolicitacoes.consolidadas[idx]) return;
    const c = dadosSolicitacoes.consolidadas[idx];
    const texto = `${c.nome} (@${c.handleOficial}): ${formatarListaComE(c.numerosConquistados)}`;
    navigator.clipboard?.writeText(texto).then(() => {
      SoundFX.play("click");
      mostrarToast("Claim consolidada copiada!", "sucesso");
    });
  }

  function renderizarPainelSolicitacoes() {
    const tit = document.getElementById("admClaimsSolTitulo");
    const sub = document.getElementById("admClaimsSolSub");
    const corpo = document.getElementById("admClaimsSolicitacoesCorpo");
    const btnHist = document.getElementById("admClaimSub-historico");
    const btnCons = document.getElementById("admClaimSub-consolidadas");
    if (!dadosSolicitacoes || !corpo) return;

    const { set, historico, consolidadas, totalSolicitacoes, totalNumerosConquistados } = dadosSolicitacoes;
    if (tit) tit.textContent = set.nome + (set.statusManual === "Excluido" ? " (Arquivado)" : "");
    if (sub) sub.textContent = `${totalSolicitacoes} solicitação(ões) recebida(s) • ${totalNumerosConquistados} número(s) conquistado(s)`;

    if (btnHist) {
      btnHist.className = subAbaVisualizacao === "historico"
        ? "text-xs font-bold px-4 py-2 rounded-full bg-soft-pink text-white shadow-soft-btn cursor-pointer"
        : "text-xs font-bold px-4 py-2 rounded-full bg-soft-bg text-soft-muted hover:bg-soft-pink-soft border border-soft-border cursor-pointer";
    }
    if (btnCons) {
      btnCons.className = subAbaVisualizacao === "consolidadas"
        ? "text-xs font-bold px-4 py-2 rounded-full bg-soft-lilac text-white cursor-pointer"
        : "text-xs font-bold px-4 py-2 rounded-full bg-soft-bg text-soft-muted hover:bg-soft-lilac-soft border border-soft-border cursor-pointer";
    }

    if (subAbaVisualizacao === "historico") {
      if (!historico || historico.length === 0) {
        corpo.innerHTML = `<div class="py-8 text-center text-xs text-soft-muted">Nenhuma solicitação recebida neste set ainda.</div>`;
        return;
      }

      corpo.innerHTML = `<div class="space-y-2.5">${historico.map(h => {
        const hFmt = formatarHorarioEnvioHMS(h.dataHoraTexto, h.timestampMs);
        return `
        <div class="bg-soft-bg/80 border border-soft-border rounded-2xl p-3.5 space-y-1.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="text-[11px] font-extrabold text-soft-pink-deep bg-soft-pink-soft border border-soft-pink-border px-2 py-0.5 rounded-full tabular-nums">#${h.ordemChegada}</span>
              <span class="font-display text-sm font-semibold text-soft-ink">${escaparHtml(h.nomeUsuario)}</span>
              <span class="text-xs font-bold text-soft-muted">@${escaparHtml(h.handleOficial)}</span>
            </div>
            <span title="${escaparHtml(h.dataHoraTexto || hFmt.completo)}" class="inline-flex items-center gap-1.5 text-[11px] font-bold text-soft-ink bg-white border border-soft-border px-2.5 py-0.5 rounded-full tabular-nums">
              <span>${escaparHtml(hFmt.hora)}</span>
              ${hFmt.data ? `<span class="text-soft-faint font-semibold">${escaparHtml(hFmt.data)}</span>` : ``}
            </span>
          </div>
          <p class="text-xs sm:text-sm text-soft-ink leading-relaxed">
            ${formatarItensHistoricoHtml(h.itens)}
          </p>
        </div>`;
      }).join("")}</div>`;
      return;
    }

    if (!consolidadas || consolidadas.length === 0) {
      corpo.innerHTML = `<div class="py-8 text-center text-xs text-soft-muted">Nenhuma claim consolidada neste set ainda.</div>`;
      return;
    }

    corpo.innerHTML = `<div class="space-y-2.5">${consolidadas.map((c, idx) => {
      const qtd = c.numerosConquistados.length;
      return `
        <div class="bg-soft-bg/80 border border-soft-border rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="space-y-1 min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-display text-sm font-semibold text-soft-ink">${escaparHtml(c.nome)}</span>
              <span class="text-xs font-bold text-soft-pink-deep">@${escaparHtml(c.handleOficial)}</span>
              <span class="text-[10px] font-bold text-soft-muted bg-white border border-soft-border px-2 py-0.5 rounded-full">${qtd} conquistado(s) • ${c.totalEnvios} envio(s)</span>
            </div>
            <p class="text-xs sm:text-sm font-bold ${qtd > 0 ? "text-soft-ink" : "text-soft-faint italic"} leading-relaxed break-words">
              ${qtd > 0 ? escaparHtml(formatarListaComE(c.numerosConquistados)) : "Nenhum número conquistado (todos duplicados)"}
            </p>
          </div>
          ${qtd > 0 ? `
            <button type="button" onclick="AdminClaims.copiarConsolidado(${idx})" class="adm-btn-ghost !py-1.5 !px-3 !text-[11px] shrink-0">
              Copiar
            </button>` : ``}
        </div>`;
    }).join("")}</div>`;
  }

  return {
    inicializar,
    carregarSets,
    trocarAbaListaSets,
    limparFormSet,
    prepararEdicaoSet,
    removerFotoExistenteForm,
    salvarSet,
    alterarStatusSet,
    confirmarExcluirSet,
    abrirSolicitacoes,
    carregarSolicitacoesSet,
    trocarSubAba,
    copiarConsolidado
  };
})();
