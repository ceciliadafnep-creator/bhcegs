/* ==========================================
   BIGHUG CEGs — SEÇÃO PÚBLICA "CLAIM" (v2)
   Arquivo: js/claims.js
   - Correção definitiva do timer: usa [data-claim-timer] + visibilitychange/pageshow
   - Preparação antecipada antes da abertura com rascunho em localStorage (por userId + setId)
   - Liberação cirúrgica do botão de envio ao zerar o timer (sem destruir o input nem perder texto)
   - Exibição e validação de QuantidadeNumeros (1..N)
   - Confirmação exibindo horário oficial em HH:mm:ss
   - Múltiplas solicitações independentes por usuário (novo requestId após cada sucesso)
   ========================================== */
const ClaimsPublico = (() => {
  let setsCache = [];
  let serverOffsetMs = 0; // serverNowMs - Date.now()
  let timerId = null;
  let carregando = false;
  let setAbertoId = "";
  let requestIdsPorSet = {};
  let enviandoPorSet = {};
  let lifecycleBound = false;

  function escaparHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function gerarUuid() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
    return "clm-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
  }

  function getRequestId(setId) {
    if (!requestIdsPorSet[setId]) requestIdsPorSet[setId] = gerarUuid();
    return requestIdsPorSet[setId];
  }

  function renovarRequestId(setId) {
    requestIdsPorSet[setId] = gerarUuid();
    return requestIdsPorSet[setId];
  }

  function agoraServidorMs() {
    return Date.now() + serverOffsetMs;
  }

  function formatarHoraHMS(dataHoraTexto, timestampMs) {
    const m = String(dataHoraTexto || "").match(/(\d{2}:\d{2}:\d{2})/);
    if (m) return m[1];
    if (timestampMs) {
      try {
        return new Date(Number(timestampMs)).toLocaleTimeString("pt-BR", {
          timeZone: "America/Sao_Paulo",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false
        });
      } catch (e) {}
    }
    return "";
  }

  /* ==========================================
     RASCUNHO LOCAL (por userId + setId)
     ========================================== */
  function chaveRascunho(setId) {
    const conta = typeof BigHugAuth !== "undefined" ? BigHugAuth.getConta() : null;
    const uid = conta && conta.userId ? String(conta.userId) : "";
    if (!uid || !setId) return "";
    return `bh_claim_draft_v1_${uid}_${setId}`;
  }

  function lerRascunho(setId) {
    const k = chaveRascunho(setId);
    if (!k) return "";
    try { return localStorage.getItem(k) || ""; } catch (e) { return ""; }
  }

  function salvarRascunho(setId, valor) {
    const k = chaveRascunho(setId);
    if (!k) return;
    const txt = String(valor || "");
    try {
      if (txt.trim()) localStorage.setItem(k, txt);
      else localStorage.removeItem(k);
    } catch (e) {}

    const badge = document.getElementById(`claimDraftBadge_${setId}`);
    if (badge) {
      badge.classList.toggle("hidden", !txt.trim());
    }
  }

  function limparRascunho(setId) {
    const k = chaveRascunho(setId);
    if (!k) return;
    try { localStorage.removeItem(k); } catch (e) {}
    const badge = document.getElementById(`claimDraftBadge_${setId}`);
    if (badge) badge.classList.add("hidden");
  }

  /* ==========================================
     STATUS, TIMER E VALIDAÇÃO DE NÚMEROS
     ========================================== */
  function calcularStatusLocal(s) {
    if (s.statusManual === "Encerrado" || s.statusManual === "Cancelado" || s.statusManual === "Excluido") {
      return s.statusManual;
    }
    if (s.statusManual === "Aberto") return "Aberto";
    if (s.aberturaMs && agoraServidorMs() >= s.aberturaMs) return "Aberto";
    return "Agendado";
  }

  function formatarContagemRegressiva(diffMs) {
    if (diffMs <= 0) return "00:00:00";
    const totalSeg = Math.floor(diffMs / 1000);
    const dias = Math.floor(totalSeg / 86400);
    const horas = Math.floor((totalSeg % 86400) / 3600);
    const mins = Math.floor((totalSeg % 3600) / 60);
    const segs = totalSeg % 60;
    const hh = String(horas).padStart(2, "0");
    const mm = String(mins).padStart(2, "0");
    const ss = String(segs).padStart(2, "0");
    return dias > 0 ? `${dias}d ${hh}:${mm}:${ss}` : `${hh}:${mm}:${ss}`;
  }

  function validarNumerosFrontend(raw, quantidadeMaxima) {
    const texto = String(raw || "").trim();
    if (!texto) return { ok: false, erro: "Informe pelo menos um número que deseja reivindicar." };

    const norm = texto.replace(/\s+e\s+/gi, ",");
    const partes = norm.split(/[\s,;\n]+/).map(s => s.trim()).filter(Boolean);
    if (partes.length === 0) return { ok: false, erro: "Informe pelo menos um número válido." };

    const maxPermitido = Number(quantidadeMaxima) >= 1 ? Number(quantidadeMaxima) : 0;
    const nums = [];
    const vistos = new Set();
    const reps = [];
    const foraLimite = [];

    for (const tok of partes) {
      if (!/^\d{1,5}$/.test(tok)) {
        return { ok: false, erro: `Valor inválido: "${tok}". Use apenas números inteiros positivos (ex: 1, 5, 6, 10).` };
      }
      const numInt = parseInt(tok, 10);
      if (numInt < 1) return { ok: false, erro: "O número 0 não é válido. Informe números a partir de 1." };
      const canon = String(numInt);
      if (maxPermitido > 0 && numInt > maxPermitido) {
        if (!foraLimite.includes(canon)) foraLimite.push(canon);
      }
      if (vistos.has(canon)) {
        if (!reps.includes(canon)) reps.push(canon);
      } else {
        vistos.add(canon);
        nums.push(canon);
      }
    }

    if (foraLimite.length > 0) {
      return {
        ok: false,
        erro: `Número(s) inválido(s) para este set (permitido de 1 até ${maxPermitido}): ${foraLimite.join(", ")}.`
      };
    }

    if (reps.length > 0) {
      return { ok: false, erro: `Número(s) repetido(s) na mesma solicitação: ${reps.join(", ")}. Remova antes de enviar.` };
    }

    return { ok: true, numeros: nums, textoLimpo: nums.join(", ") };
  }

  /* ==========================================
     INICIALIZAÇÃO, TIMER CONTÍNUO & LIFECYCLE
     ========================================== */
  function vincularEventosCicloVida() {
    if (lifecycleBound) return;
    lifecycleBound = true;

    const retomarSeVisivel = () => {
      const sec = document.getElementById("view-claims");
      if (!sec || sec.classList.contains("hidden")) return;
      atualizarContagensNaTela();
      if (!timerId) iniciarTimer();
    };

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) retomarSeVisivel();
    });
    window.addEventListener("pageshow", retomarSeVisivel);
  }

  async function inicializar() {
    vincularEventosCicloVida();
    pararTimer();
    await carregarSets();
    iniciarTimer();
  }

  function iniciarTimer() {
    pararTimer();
    timerId = setInterval(() => {
      const sec = document.getElementById("view-claims");
      if (!sec || sec.classList.contains("hidden")) {
        pararTimer();
        return;
      }
      atualizarContagensNaTela();
    }, 1000);
  }

  function pararTimer() {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  /* Expõe se há algum set prestes a abrir (±30s) para o módulo de presença pausar heartbeats */
  function estaEmJanelaCriticaAbertura() {
    const agora = agoraServidorMs();
    return setsCache.some(s => {
      if (s.statusManual === "Encerrado" || s.statusManual === "Cancelado") return false;
      if (!s.aberturaMs) return false;
      return Math.abs(s.aberturaMs - agora) <= 30000;
    });
  }

  async function carregarSets(silencioso = false) {
    if (carregando) return;
    carregando = true;

    const listaEl = document.getElementById("claimsListaSets");
    if (listaEl && !silencioso) {
      listaEl.innerHTML = `
        <div class="col-span-full bg-white rounded-[28px] border border-soft-border shadow-card p-10 text-center space-y-3">
          <div class="inline-flex items-center gap-1.5">
            <span class="loader-dot w-2 h-2 rounded-full bg-soft-pink" style="animation-delay: 0ms;"></span>
            <span class="loader-dot w-2 h-2 rounded-full bg-soft-lilac" style="animation-delay: 140ms;"></span>
            <span class="loader-dot w-2 h-2 rounded-full bg-soft-blue" style="animation-delay: 280ms;"></span>
          </div>
          <p class="text-xs font-semibold text-soft-muted">Carregando sets de Claims...</p>
        </div>`;
    }

    try {
      const res = await fetch(`${API_URL_INTER}?action=claimsListarSetsPublicos&t=${Date.now()}`)
        .then(r => r.json());

      if (res && res.serverNowMs) {
        serverOffsetMs = Number(res.serverNowMs) - Date.now();
      }
      setsCache = Array.isArray(res?.sets) ? res.sets : [];
      renderizarListaSets();
    } catch (err) {
      if (listaEl) {
        listaEl.innerHTML = `
          <div class="col-span-full bg-white rounded-[28px] border border-soft-pink-border shadow-card p-8 text-center space-y-2">
            <p class="font-display text-base font-semibold text-soft-pink-deep">Não foi possível carregar as Claims agora</p>
            <p class="text-xs text-soft-muted">Tente atualizar novamente em alguns instantes.</p>
          </div>`;
      }
    } finally {
      carregando = false;
    }
  }

  function liberarSetAbertoCirurgicamente(setId) {
    // Atualiza badges de status deste set sem recriar o <input> (preserva texto digitado e foco!)
    document.querySelectorAll(`[data-claim-badge="${setId}"]`).forEach(el => {
      el.innerHTML = badgeStatusSet("Aberto");
    });

    const bannerAg = document.getElementById(`claimBannerAgendado_${setId}`);
    const bannerAb = document.getElementById(`claimBannerAberto_${setId}`);
    if (bannerAg) bannerAg.classList.add("hidden");
    if (bannerAb) bannerAb.classList.remove("hidden");

    const avisoPrep = document.getElementById(`claimAvisoPrep_${setId}`);
    if (avisoPrep) avisoPrep.classList.add("hidden");

    const btn = document.getElementById(`btnClaimEnviar_${setId}`);
    if (btn && !enviandoPorSet[setId]) {
      btn.disabled = false;
      btn.textContent = "Enviar Claim";
      btn.className = "btn-interactive btn-sheen w-full bg-soft-pink hover:bg-soft-pink-hover text-white font-display font-medium text-sm py-3 rounded-2xl shadow-soft-btn cursor-pointer disabled:opacity-65 disabled:cursor-wait";
    }

    const erroEl = document.getElementById(`claimErro_${setId}`);
    if (erroEl) erroEl.classList.add("hidden");

    SoundFX.play("loaded");
    mostrarToast("Claim aberta! Você já pode enviar sua solicitação.", "sucesso");
  }

  function atualizarContagensNaTela() {
    const agora = agoraServidorMs();
    let abriuAlgumNaLista = false;

    setsCache.forEach(s => {
      const stAnterior = s.statusEfetivo;
      const stNovo = calcularStatusLocal(s);

      if (stAnterior === "Agendado" && stNovo === "Aberto") {
        s.statusEfetivo = "Aberto";
        if (setAbertoId === s.setId) {
          liberarSetAbertoCirurgicamente(s.setId);
        } else {
          abriuAlgumNaLista = true;
        }
      }

      if (stNovo === "Agendado") {
        const txt = formatarContagemRegressiva(s.aberturaMs - agora);
        document.querySelectorAll(`[data-claim-timer="${s.setId}"]`).forEach(el => {
          el.textContent = txt;
        });
      }
    });

    if (abriuAlgumNaLista && !setAbertoId) {
      renderizarListaSets();
    }
  }

  function badgeStatusSet(st) {
    if (st === "Aberto") {
      return `<span class="inline-flex items-center gap-1.5 text-[10px] font-bold text-soft-mint-deep bg-soft-mint-soft border border-soft-mint-border px-2.5 py-0.5 rounded-full"><span class="w-1.5 h-1.5 rounded-full bg-soft-mint animate-pulse"></span>Aberto</span>`;
    }
    if (st === "Encerrado") {
      return `<span class="inline-flex items-center text-[10px] font-bold text-soft-muted bg-soft-bg border border-soft-border px-2.5 py-0.5 rounded-full">Encerrado</span>`;
    }
    return `<span class="inline-flex items-center gap-1.5 text-[10px] font-bold text-soft-yellow-deep bg-soft-yellow-soft border border-soft-yellow-border px-2.5 py-0.5 rounded-full">Agendado</span>`;
  }

  function renderizarListaSets() {
    const listaEl = document.getElementById("claimsListaSets");
    const detalheEl = document.getElementById("claimsDetalheWrap");
    if (!listaEl) return;

    if (setAbertoId) {
      const existe = setsCache.find(x => x.setId === setAbertoId);
      if (existe) {
        listaEl.classList.add("hidden");
        if (detalheEl) detalheEl.classList.remove("hidden");
        renderizarDetalheSet(setAbertoId);
        return;
      }
      setAbertoId = "";
    }

    listaEl.classList.remove("hidden");
    if (detalheEl) detalheEl.classList.add("hidden");

    if (setsCache.length === 0) {
      listaEl.innerHTML = `
        <div class="col-span-full bg-white rounded-[28px] border border-soft-border shadow-card p-10 text-center space-y-2.5">
          <p class="font-display text-lg font-semibold text-soft-ink">Nenhuma Claim disponível no momento</p>
          <p class="text-xs text-soft-muted max-w-md mx-auto leading-relaxed">Assim que a Staff cadastrar um novo set para claim, ele aparecerá aqui com as fotos e o horário de abertura.</p>
        </div>`;
      return;
    }

    listaEl.innerHTML = setsCache.map((s, idx) => {
      const st = calcularStatusLocal(s);
      s.statusEfetivo = st;
      const capa = (s.fotos && s.fotos.length > 0) ? s.fotos[0].url : "";
      const timerTxt = st === "Agendado" ? formatarContagemRegressiva(s.aberturaMs - agoraServidorMs()) : "";
      const atraso = Math.min(idx * 55, 300);
      const qtdNums = Number(s.quantidadeNumeros) || 0;

      return `
        <article class="ceg-card-enter bg-white rounded-[26px] border border-soft-border shadow-card overflow-hidden flex flex-col min-w-0" style="--delay: ${atraso}ms;">
          <div class="relative aspect-[16/10] w-full bg-soft-bg/85 overflow-hidden flex items-center justify-center p-2">
            ${capa
              ? `<img src="${escaparHtml(capa)}" alt="${escaparHtml(s.nome)}" loading="lazy" class="max-w-full max-h-full w-auto h-auto object-contain rounded-2xl">`
              : `<div class="w-full h-full rounded-2xl bg-soft-pink-soft/50 border border-soft-pink-border flex items-center justify-center text-xs font-bold text-soft-pink-deep">Sem foto</div>`}
            <div class="absolute top-3 left-3" data-claim-badge="${s.setId}">${badgeStatusSet(st)}</div>
            ${s.fotos && s.fotos.length > 1 ? `<span class="absolute bottom-3 right-3 text-[10px] font-bold bg-white/90 text-soft-ink border border-soft-border px-2.5 py-0.5 rounded-full">${s.fotos.length} fotos</span>` : ``}
          </div>

          <div class="p-5 flex-1 flex flex-col justify-between gap-3.5 min-w-0">
            <div class="space-y-1.5">
              <h3 class="font-display text-base sm:text-lg font-semibold text-soft-ink leading-snug break-words">${escaparHtml(s.nome)}</h3>
              ${qtdNums > 0 ? `<p class="text-[11px] font-bold text-soft-lilac-deep">${qtdNums} ${qtdNums === 1 ? "número disponível" : "números disponíveis"}${s.vagasExtrasTexto ? ` · Repetidos: ${escaparHtml(s.vagasExtrasTexto)}` : ""}</p>` : ``}
              ${s.descricao ? `<p class="text-xs text-soft-muted leading-relaxed line-clamp-2 whitespace-pre-wrap">${escaparHtml(s.descricao)}</p>` : ``}
              <p class="text-[11px] font-semibold text-soft-faint">Abertura: <strong class="text-soft-ink">${escaparHtml(s.aberturaTexto)}</strong> (Brasília)</p>
              ${st === "Agendado" ? `
                <div class="inline-flex items-center gap-2 bg-soft-yellow-soft border border-soft-yellow-border text-soft-yellow-deep px-3 py-1 rounded-full text-xs font-extrabold tabular-nums mt-1">
                  <span>Abre em:</span>
                  <span data-claim-timer="${s.setId}">${timerTxt}</span>
                </div>` : ``}
            </div>

            <div class="pt-3 border-t border-soft-divider">
              <button
                type="button"
                data-ripple
                onclick="ClaimsPublico.abrirSet('${s.setId}')"
                class="btn-interactive btn-sheen w-full inline-flex items-center justify-center gap-1.5 ${
                  st === "Aberto"
                    ? "bg-soft-pink hover:bg-soft-pink-hover text-white shadow-soft-btn"
                    : "bg-soft-bg hover:bg-soft-pink-soft text-soft-ink hover:text-soft-pink-deep border border-soft-border"
                } font-display font-medium text-sm py-2.5 px-4 rounded-2xl cursor-pointer">
                <span>${st === "Aberto" ? "Participar da Claim" : (st === "Agendado" ? "Preparar Claim & Ver fotos" : "Ver detalhes e fotos")}</span>
              </button>
            </div>
          </div>
        </article>`;
    }).join("");
  }

  function abrirSet(setId) {
    SoundFX.play("click");
    setAbertoId = setId;
    renderizarListaSets();
    if (!timerId) iniciarTimer();
    window.scrollTo({ top: 0, behavior: prefereMovimentoReduzido() ? "auto" : "smooth" });
  }

  function voltarParaLista() {
    SoundFX.play("back");
    setAbertoId = "";
    renderizarListaSets();
  }

  function abrirFotoSet(setId, fotoIdx, imgEl) {
    const s = setsCache.find(x => x.setId === setId);
    if (!s || !Array.isArray(s.fotos) || !s.fotos[fotoIdx]) return;
    const lb = s.fotos.map(f => ({ url: f.url, nome: `${s.nome} — ${f.nome || "Foto"}` }));
    if (typeof abrirLightbox === "function") abrirLightbox(lb, fotoIdx, imgEl);
  }

  function renderizarDetalheSet(setId) {
    const corpo = document.getElementById("claimsDetalheCorpo");
    const s = setsCache.find(x => x.setId === setId);
    if (!corpo || !s) return;

    const st = calcularStatusLocal(s);
    s.statusEfetivo = st;
    const logado = typeof BigHugAuth !== "undefined" && BigHugAuth.isLogado();
    const conta = logado ? BigHugAuth.getConta() : null;
    const timerTxt = st === "Agendado" ? formatarContagemRegressiva(s.aberturaMs - agoraServidorMs()) : "00:00:00";
    const qtdNums = Number(s.quantidadeNumeros) || 0;
    const rascunhoSalvo = logado ? lerRascunho(s.setId) : "";

    const fotosHtml = (s.fotos && s.fotos.length > 0)
      ? `<div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          ${s.fotos.map((f, idx) => `
            <button type="button" onclick="ClaimsPublico.abrirFotoSet('${s.setId}', ${idx}, this.querySelector('img'))" class="bg-soft-bg border border-soft-border rounded-2xl p-1.5 aspect-square flex items-center justify-center overflow-hidden cursor-zoom-in group">
              <img src="${escaparHtml(f.url)}" alt="${escaparHtml(f.nome || s.nome)}" loading="lazy" class="max-w-full max-h-full object-contain rounded-xl transition-transform duration-300 group-hover:scale-[1.03]">
            </button>`).join("")}
        </div>`
      : ``;

    let blocoAcao = "";
    if (st === "Encerrado") {
      blocoAcao = `
        <div class="bg-soft-bg border border-soft-border rounded-3xl p-5 text-center space-y-1.5">
          <p class="font-display text-base font-semibold text-soft-ink">Esta Claim foi encerrada</p>
          <p class="text-xs text-soft-muted">Não estamos mais recebendo novas solicitações para este set.</p>
        </div>`;
    } else {
      const bannerTimerHtml = `
        <div id="claimBannerAgendado_${s.setId}" class="${st === "Agendado" ? "" : "hidden"} bg-soft-yellow-soft/85 border border-soft-yellow-border rounded-3xl p-5 text-center space-y-1.5">
          <p class="text-[11px] font-bold uppercase tracking-wider text-soft-yellow-deep">Abertura programada</p>
          <p data-claim-timer="${s.setId}" class="font-display text-3xl sm:text-4xl font-semibold text-soft-ink tabular-nums">${timerTxt}</p>
          <p class="text-xs text-soft-muted">O botão de envio será liberado automaticamente às <strong>${escaparHtml(s.aberturaTexto)}</strong> (horário de Brasília).</p>
        </div>
        <div id="claimBannerAberto_${s.setId}" class="${st === "Aberto" ? "" : "hidden"} bg-soft-mint-soft/80 border border-soft-mint-border rounded-2xl px-4 py-2.5 text-center text-xs font-bold text-soft-mint-deep">
          Claim aberta! Envie sua solicitação agora.
        </div>`;

      if (!logado) {
        blocoAcao = `
          ${bannerTimerHtml}
          <div class="bg-soft-pink-soft/75 border border-soft-pink-border rounded-3xl p-5 text-center space-y-3">
            <p class="font-display text-base font-semibold text-soft-ink">Entre na sua conta para participar</p>
            <p class="text-xs text-soft-muted">Seu nome e @ são identificados automaticamente pela sua conta BigHug para garantir segurança na ordem de chegada.</p>
            <button type="button" data-ripple onclick="BigHugAuth.abrirModalLogin()" class="btn-interactive btn-sheen bg-soft-pink hover:bg-soft-pink-hover text-white font-display font-medium text-sm px-6 py-2.5 rounded-full shadow-soft-btn cursor-pointer">
              Entrar na minha conta
            </button>
          </div>`;
      } else {
        const ehAgendado = st === "Agendado";
        blocoAcao = `
          ${bannerTimerHtml}

          <div id="claimFormWrap_${s.setId}" class="bg-soft-bg/75 border border-soft-pink-border rounded-3xl p-5 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-soft-divider">
              <div>
                <p class="text-[10px] font-bold uppercase tracking-wider text-soft-faint">Enviando como</p>
                <p class="text-sm font-bold text-soft-ink">${escaparHtml(conta?.nome || "")} <span class="text-soft-pink-deep">@${escaparHtml(conta?.handleOficial || "")}</span></p>
              </div>
              <div class="flex items-center gap-1.5 flex-wrap">
                <span id="claimDraftBadge_${s.setId}" class="${rascunhoSalvo.trim() ? "" : "hidden"} text-[10px] font-bold text-soft-yellow-deep bg-soft-yellow-soft border border-soft-yellow-border px-2.5 py-0.5 rounded-full">
                  Preparada — ainda não enviada
                </span>
                <span class="text-[10px] font-bold text-soft-mint-deep bg-soft-mint-soft border border-soft-mint-border px-2.5 py-0.5 rounded-full">Conta verificada</span>
              </div>
            </div>

            <div id="claimAvisoPrep_${s.setId}" class="${ehAgendado ? "" : "hidden"} bg-soft-blue-soft/75 border border-soft-blue-border rounded-2xl px-3.5 py-2.5 text-[11px] font-semibold text-soft-blue-deep leading-relaxed">
              Você já pode deixar seus números digitados abaixo. <strong>Preparar não reserva prioridade</strong> — o envio só será registrado quando o timer zerar e você clicar em <strong>Enviar Claim</strong>.
            </div>

            <form onsubmit="ClaimsPublico.enviarSolicitacao(event, '${s.setId}')" class="space-y-3">
              <div>
                <label for="claimInputNumeros_${s.setId}" class="block text-xs font-bold text-soft-ink mb-1.5">
                  Números desejados (na ordem de preferência)${qtdNums > 0 ? ` — 1 a ${qtdNums}` : ""} *
                </label>
                <input
                  type="text"
                  id="claimInputNumeros_${s.setId}"
                  required
                  autocomplete="off"
                  value="${escaparHtml(rascunhoSalvo)}"
                  oninput="ClaimsPublico.aoDigitarNumeros('${s.setId}', this.value)"
                  placeholder="Ex: 1, 5, 6, 10, 12"
                  class="w-full rounded-2xl border border-soft-border bg-white focus:border-soft-pink focus:outline-none px-4 py-3 text-sm font-bold text-soft-ink">
                <p class="text-[11px] text-soft-muted mt-1.5">
                  Separe os números por vírgula ou espaço. A ordem digitada será preservada e sua posição de chegada é registrada no servidor.
                </p>
              </div>

              <div id="claimErro_${s.setId}" class="hidden bg-soft-pink-soft border border-soft-pink text-soft-pink-deep rounded-2xl px-4 py-2.5 text-xs font-bold"></div>

              <button
                type="submit"
                id="btnClaimEnviar_${s.setId}"
                ${ehAgendado ? "disabled" : ""}
                data-ripple
                class="btn-interactive ${ehAgendado ? "w-full bg-soft-border/70 text-soft-muted font-display font-medium text-sm py-3 rounded-2xl cursor-not-allowed" : "btn-sheen w-full bg-soft-pink hover:bg-soft-pink-hover text-white font-display font-medium text-sm py-3 rounded-2xl shadow-soft-btn cursor-pointer"} disabled:opacity-65">
                ${ehAgendado ? "Aguardando abertura..." : "Enviar Claim"}
              </button>
            </form>
          </div>

          <div id="claimSucesso_${s.setId}" class="hidden bg-white border border-soft-mint-border rounded-3xl p-6 text-center space-y-3"></div>`;
      }
    }

    corpo.innerHTML = `
      <div class="bg-white rounded-[28px] border border-soft-border shadow-card p-5 sm:p-7 space-y-5">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="space-y-1 min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <span data-claim-badge="${s.setId}">${badgeStatusSet(st)}</span>
              ${qtdNums > 0 ? `<span class="text-[10px] font-bold text-soft-lilac-deep bg-soft-lilac-soft border border-soft-lilac-border px-2.5 py-0.5 rounded-full">${qtdNums} ${qtdNums === 1 ? "número disponível" : "números disponíveis"}</span>` : ``}
              ${s.vagasExtrasTexto ? `<span class="text-[10px] font-bold text-soft-blue-deep bg-soft-blue-soft border border-soft-blue-border px-2.5 py-0.5 rounded-full">Repetidos: ${escaparHtml(s.vagasExtrasTexto)}</span>` : ``}
              <span class="text-[11px] font-semibold text-soft-faint">Abertura: ${escaparHtml(s.aberturaTexto)} (Brasília)</span>
            </div>
            <h2 class="font-display text-xl sm:text-2xl font-semibold text-soft-ink leading-tight break-words">${escaparHtml(s.nome)}</h2>
          </div>
        </div>

        ${s.descricao ? `<p class="text-xs sm:text-sm text-soft-muted leading-relaxed whitespace-pre-wrap bg-soft-bg border border-soft-divider rounded-2xl p-4">${escaparHtml(s.descricao)}</p>` : ``}

        ${fotosHtml}

        ${blocoAcao}
      </div>`;
  }

  function aoDigitarNumeros(setId, valor) {
    salvarRascunho(setId, valor);
    const erroEl = document.getElementById(`claimErro_${setId}`);
    if (erroEl) erroEl.classList.add("hidden");
  }

  async function enviarSolicitacao(evt, setId) {
    if (evt) evt.preventDefault();
    if (enviandoPorSet[setId]) return;

    const s = setsCache.find(x => x.setId === setId);
    const erroEl = document.getElementById(`claimErro_${setId}`);
    const inputEl = document.getElementById(`claimInputNumeros_${setId}`);
    const btnEl = document.getElementById(`btnClaimEnviar_${setId}`);
    if (erroEl) erroEl.classList.add("hidden");

    if (typeof BigHugAuth === "undefined" || !BigHugAuth.isLogado()) {
      BigHugAuth?.abrirModalLogin();
      return;
    }

    if (s && calcularStatusLocal(s) === "Agendado") {
      SoundFX.play("error");
      if (erroEl) {
        erroEl.textContent = "Aguarde o horário oficial de abertura para enviar sua claim.";
        erroEl.classList.remove("hidden");
      }
      return;
    }

    const val = validarNumerosFrontend(inputEl?.value || "", s ? s.quantidadeNumeros : 0);
    if (!val.ok) {
      SoundFX.play("error");
      if (erroEl) {
        erroEl.textContent = val.erro;
        erroEl.classList.remove("hidden");
      }
      return;
    }

    enviandoPorSet[setId] = true;
    const reqId = getRequestId(setId);
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = "Registrando sua posição na fila...";
    }

    try {
      let res = null;
      for (let tentativa = 1; tentativa <= 2; tentativa++) {
        const resp = await fetch(API_URL_INTER, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "claimsEnviarSolicitacao",
            userToken: BigHugAuth.getToken(),
            setId,
            numeros: val.numeros,
            requestId: reqId
          })
        });
        res = JSON.parse(await resp.text());
        if (res.sucesso || !res.retryable) break;
        await new Promise(r => setTimeout(r, 700));
      }

      if (!res || !res.sucesso) {
        SoundFX.play("error");
        if (res && res.serverNowMs) {
          serverOffsetMs = Number(res.serverNowMs) - Date.now();
        }
        if (erroEl) {
          erroEl.textContent = (res && res.erro) ? res.erro : "Não foi possível registrar sua solicitação.";
          erroEl.classList.remove("hidden");
        }
        return;
      }

      // Sucesso: limpa o rascunho local e renova requestId para permitir nova solicitação independente
      limparRascunho(setId);
      renovarRequestId(setId);
      SoundFX.play("success");

      const sol = res.solicitacao || {};
      const horaHMS = formatarHoraHMS(sol.dataHoraTexto, sol.timestampMs);
      const formWrap = document.getElementById(`claimFormWrap_${setId}`);
      const sucWrap = document.getElementById(`claimSucesso_${setId}`);
      if (formWrap) formWrap.classList.add("hidden");
      if (sucWrap) {
        sucWrap.innerHTML = `
          <div class="w-12 h-12 rounded-2xl bg-soft-mint-soft border border-soft-mint-border flex items-center justify-center mx-auto success-pop">
            <svg class="w-6 h-6" viewBox="0 0 28 28" fill="none">
              <circle cx="14" cy="14" r="9.5" fill="#CAF2E0" stroke="#21825F" stroke-width="1.6"/>
              <path d="M9.8 14.3L12.7 17.2L18.4 11.2" stroke="#21825F" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </div>
          <div>
            <span class="inline-block text-[11px] font-bold text-soft-mint-deep bg-soft-mint-soft border border-soft-mint-border px-3 py-0.5 rounded-full mb-1.5">
              Posição de chegada #${Number(sol.ordemChegada) || 1} • ${escaparHtml(sol.solicitacaoId || "")}
            </span>
            <h3 class="font-display text-lg font-semibold text-soft-ink">Solicitação registrada com sucesso!</h3>
            <p class="text-xs text-soft-muted mt-1">
              Enviado às <strong class="text-soft-ink tabular-nums">${escaparHtml(horaHMS || sol.dataHoraTexto || "")}</strong> (horário oficial do servidor).
            </p>
          </div>
          <div class="bg-soft-bg border border-soft-divider rounded-2xl p-3.5 text-xs text-soft-ink">
            <strong>Números solicitados:</strong> ${escaparHtml(sol.numerosTexto || val.textoLimpo)}
          </div>
          <button
            type="button"
            onclick="ClaimsPublico.prepararNovaSolicitacao('${setId}')"
            class="btn-interactive bg-soft-pink hover:bg-soft-pink-hover text-white font-display font-medium text-xs px-5 py-2.5 rounded-full shadow-soft-btn cursor-pointer">
            Enviar nova solicitação neste set
          </button>`;
        sucWrap.classList.remove("hidden");
      }
      mostrarToast("Claim registrada com sucesso!", "sucesso");
    } catch (err) {
      SoundFX.play("error");
      if (erroEl) {
        erroEl.textContent = "Erro de conexão ao enviar sua claim. Tente novamente.";
        erroEl.classList.remove("hidden");
      }
    } finally {
      enviandoPorSet[setId] = false;
      if (btnEl && (!s || calcularStatusLocal(s) === "Aberto")) {
        btnEl.disabled = false;
        btnEl.textContent = "Enviar Claim";
      }
    }
  }

  function prepararNovaSolicitacao(setId) {
    SoundFX.play("click");
    renovarRequestId(setId);
    limparRascunho(setId);
    const formWrap = document.getElementById(`claimFormWrap_${setId}`);
    const sucWrap = document.getElementById(`claimSucesso_${setId}`);
    const inputEl = document.getElementById(`claimInputNumeros_${setId}`);
    const erroEl = document.getElementById(`claimErro_${setId}`);
    if (sucWrap) sucWrap.classList.add("hidden");
    if (formWrap) formWrap.classList.remove("hidden");
    if (erroEl) erroEl.classList.add("hidden");
    if (inputEl) {
      inputEl.value = "";
      inputEl.focus();
    }
  }

  return {
    inicializar,
    carregarSets,
    abrirSet,
    voltarParaLista,
    abrirFotoSet,
    aoDigitarNumeros,
    enviarSolicitacao,
    prepararNovaSolicitacao,
    estaEmJanelaCriticaAbertura
  };
})();
