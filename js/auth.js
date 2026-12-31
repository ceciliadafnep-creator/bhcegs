/* ==========================================
   BIGHUG CEGs — AUTENTICAÇÃO & ÁREA DE MEMBROS (ETAPA 3)
   Arquivo: js/auth.js
   - Derivação de senha no cliente via Web Crypto API (PBKDF2-HMAC-SHA256, 300.000 iterações)
   - Cadastro automático, Login (e-mail ou @) e Conclusão de Recuperação Administrativa
   - Sessão stateless (token HMAC-SHA256) sem expor credenciais
   ========================================== */
const BigHugAuth = (() => {
  const KEY_USER_TOKEN = "bh_usr_tok_v1";
  const KEY_USER_CONTA = "bh_usr_conta_v1";
  const CLIENT_PBKDF2_SALT = "bighug_cegs_client_pbkdf2_v1";
  const CLIENT_PBKDF2_ITERS = 300000;

  let contaAtual = null;
  let validandoSessao = false;

  function escaparHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getToken() {
    return localStorage.getItem(KEY_USER_TOKEN) || sessionStorage.getItem(KEY_USER_TOKEN) || "";
  }

  function getConta() {
    if (contaAtual) return contaAtual;
    const raw = localStorage.getItem(KEY_USER_CONTA) || sessionStorage.getItem(KEY_USER_CONTA);
    if (!raw) return null;
    try {
      contaAtual = JSON.parse(raw);
      return contaAtual;
    } catch (e) {
      return null;
    }
  }

  function isLogado() {
    return Boolean(getToken() && getConta());
  }

  function aplicarTemaSite(tema) {
    const valor = (String(tema || "").trim().toLowerCase() === "dark") ? "dark" : "light";
    document.documentElement.dataset.siteTheme = valor;
  }

  function salvarSessao(token, conta, persistir = true) {
    limparSessaoLocal();
    contaAtual = conta || null;
    const storage = persistir ? localStorage : sessionStorage;
    if (token) storage.setItem(KEY_USER_TOKEN, token);
    if (conta) storage.setItem(KEY_USER_CONTA, JSON.stringify(conta));
    aplicarTemaSite(conta && conta.perfil ? conta.perfil.temaSite : "light");
    atualizarHeroConta();
  }

  function atualizarContaLocal(novaConta, novoToken) {
    const usaLocal = Boolean(localStorage.getItem(KEY_USER_TOKEN));
    const tok = novoToken || getToken();
    salvarSessao(tok, novaConta, usaLocal);
  }

  function limparSessaoLocal() {
    contaAtual = null;
    localStorage.removeItem(KEY_USER_TOKEN);
    localStorage.removeItem(KEY_USER_CONTA);
    sessionStorage.removeItem(KEY_USER_TOKEN);
    sessionStorage.removeItem(KEY_USER_CONTA);
    aplicarTemaSite("light");
  }

  /* ==========================================
     WEB CRYPTO API: PBKDF2-HMAC-SHA256 (300.000 iterações)
     ========================================== */
  async function derivarSenhaCliente(rawPassword) {
    const senha = String(rawPassword || "");
    if (!window.crypto || !window.crypto.subtle) {
      return senha;
    }
    const enc = new TextEncoder();
    const keyMaterial = await window.crypto.subtle.importKey(
      "raw",
      enc.encode(senha),
      { name: "PBKDF2" },
      false,
      ["deriveBits"]
    );
    const bits = await window.crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt: enc.encode(CLIENT_PBKDF2_SALT),
        iterations: CLIENT_PBKDF2_ITERS,
        hash: "SHA-256"
      },
      keyMaterial,
      256
    );
    return Array.from(new Uint8Array(bits))
      .map(b => b.toString(16).padStart(2, "0"))
      .join("");
  }

  async function postHub(payload) {
    const res = await fetch(API_URL_INTER, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    });
    const txt = await res.text();
    let json;
    try {
      json = JSON.parse(txt);
    } catch (e) {
      throw new Error("Resposta inválida do servidor.");
    }
    if (json.userAuthError) {
      limparSessaoLocal();
      atualizarHeroConta();
    }
    return json;
  }

  function formatarWhatsappInput(input) {
    if (!input) return;
    let d = String(input.value || "").replace(/\D/g, "").slice(0, 11);
    if (d.length > 6) input.value = `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
    else if (d.length > 2) input.value = `(${d.slice(0, 2)}) ${d.slice(2)}`;
    else if (d.length > 0) input.value = `(${d}`;
    else input.value = "";
  }

  function obterIniciais(nome) {
    const partes = String(nome || "BH").trim().split(/\s+/).filter(Boolean);
    if (partes.length === 0) return "BH";
    if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
    return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
  }

  /* ==========================================
     ATUALIZAÇÃO DO BLOCO NA PÁGINA INICIAL (#heroSection)
     ========================================== */
  function atualizarHeroConta() {
    const boxDeslogado = document.getElementById("heroAuthDeslogado");
    const boxLogado = document.getElementById("heroAuthLogado");
    if (!boxDeslogado || !boxLogado) return;

    const conta = getConta();
    const token = getToken();

    if (!token || !conta) {
      boxDeslogado.classList.remove("hidden");
      boxLogado.classList.add("hidden");
      return;
    }

    boxDeslogado.classList.add("hidden");
    boxLogado.classList.remove("hidden");

    const avatarEl = document.getElementById("heroAuthAvatar");
    const nomeEl = document.getElementById("heroAuthNome");
    const handleEl = document.getElementById("heroAuthHandle");

    if (nomeEl) nomeEl.textContent = conta.nome || "Minihug";
    if (handleEl) handleEl.textContent = "@" + (conta.handleOficial || "");

    if (avatarEl) {
      const avatarUrl = conta.perfil && conta.perfil.avatarUrl;
      if (avatarUrl) {
        avatarEl.innerHTML = `<img src="${escaparHtml(avatarUrl)}" alt="${escaparHtml(conta.nome)}" class="w-full h-full object-cover">`;
      } else {
        avatarEl.innerHTML = `<span class="font-display text-base font-semibold text-soft-pink-deep">${escaparHtml(obterIniciais(conta.nome))}</span>`;
      }
    }
  }

  async function validarSessaoSilenciosa() {
    const token = getToken();
    if (!token || validandoSessao) return;
    validandoSessao = true;
    try {
      const res = await postHub({ action: "contaObterSessao", userToken: token });
      if (res.sucesso && res.conta) {
        atualizarContaLocal(res.conta, token);
      } else {
        limparSessaoLocal();
        atualizarHeroConta();
      }
    } catch (e) {
      // Mantém estado local em caso de oscilação de rede
    } finally {
      validandoSessao = false;
    }
  }

  /* ==========================================
     CONTROLE DOS MODAIS DE AUTENTICAÇÃO
     ========================================== */
  function abrirModalCadastro() {
    SoundFX.play("click");
    const err = document.getElementById("authCadErro");
    if (err) err.classList.add("hidden");
    abrirModalSuave("modalAuthCadastro");
    setTimeout(() => document.getElementById("authCadNome")?.focus(), 180);
  }

  function abrirModalLogin() {
    SoundFX.play("click");
    const err = document.getElementById("authLogErro");
    if (err) err.classList.add("hidden");
    abrirModalSuave("modalAuthLogin");
    setTimeout(() => document.getElementById("authLogIdent")?.focus(), 180);
  }

  function abrirModalRecuperacao() {
    SoundFX.play("click");
    const err = document.getElementById("authRecErro");
    if (err) err.classList.add("hidden");
    abrirModalSuave("modalAuthRecuperacao");
    setTimeout(() => document.getElementById("authRecHandle")?.focus(), 180);
  }

  function trocarParaLogin() {
    fecharModalSuave("modalAuthCadastro");
    fecharModalSuave("modalAuthRecuperacao");
    setTimeout(() => abrirModalLogin(), 200);
  }

  function trocarParaCadastro() {
    fecharModalSuave("modalAuthLogin");
    fecharModalSuave("modalAuthRecuperacao");
    setTimeout(() => abrirModalCadastro(), 200);
  }

  function trocarParaRecuperacao() {
    fecharModalSuave("modalAuthLogin");
    fecharModalSuave("modalAuthCadastro");
    setTimeout(() => abrirModalRecuperacao(), 200);
  }

  /* ==========================================
     SUBMISSÃO: CADASTRO, LOGIN, RECUPERAÇÃO E LOGOUT
     ========================================== */
  async function enviarCadastro(evt) {
    if (evt) evt.preventDefault();
    const nome = (document.getElementById("authCadNome")?.value || "").trim();
    const handle = (document.getElementById("authCadHandle")?.value || "").trim();
    const whatsapp = (document.getElementById("authCadWhatsapp")?.value || "").trim();
    const email = (document.getElementById("authCadEmail")?.value || "").trim();
    const senha = document.getElementById("authCadSenha")?.value || "";
    const confirmar = document.getElementById("authCadConfirmar")?.value || "";
    const errEl = document.getElementById("authCadErro");
    const btn = document.getElementById("btnAuthCadEnviar");

    if (errEl) errEl.classList.add("hidden");

    if (senha.length < 8) {
      SoundFX.play("error");
      if (errEl) { errEl.textContent = "A senha deve ter pelo menos 8 caracteres."; errEl.classList.remove("hidden"); }
      return;
    }
    if (senha !== confirmar) {
      SoundFX.play("error");
      if (errEl) { errEl.textContent = "A confirmação de senha não confere."; errEl.classList.remove("hidden"); }
      return;
    }

    if (btn) { btn.disabled = true; btn.textContent = "Criando conta..."; }

    try {
      const senhaDerivada = await derivarSenhaCliente(senha);
      const res = await postHub({
        action: "contaCadastrar",
        nome,
        handle,
        whatsapp,
        email,
        password: senhaDerivada,
        confirmPassword: senhaDerivada
      });

      if (!res.sucesso) {
        SoundFX.play("error");
        if (errEl) { errEl.textContent = res.erro || "Não foi possível criar a conta."; errEl.classList.remove("hidden"); }
        acionarShake(document.querySelector("#modalAuthCadastro .modal-panel"));
        return;
      }

      salvarSessao(res.userToken, res.conta, true);
      document.getElementById("formAuthCadastro")?.reset();
      SoundFX.play("success");
      fecharModalSuave("modalAuthCadastro");
      mostrarToast(`Conta criada! Bem-vinda, ${res.conta.nome}!`, "sucesso");
    } catch (err) {
      SoundFX.play("error");
      if (errEl) { errEl.textContent = "Erro de conexão: " + err.message; errEl.classList.remove("hidden"); }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Criar minha conta"; }
    }
  }

  async function enviarLogin(evt) {
    if (evt) evt.preventDefault();
    const identificador = (document.getElementById("authLogIdent")?.value || "").trim();
    const senha = document.getElementById("authLogSenha")?.value || "";
    const manter = Boolean(document.getElementById("authLogManter")?.checked);
    const errEl = document.getElementById("authLogErro");
    const btn = document.getElementById("btnAuthLogEnviar");

    if (errEl) errEl.classList.add("hidden");
    if (!identificador || !senha) {
      SoundFX.play("error");
      if (errEl) { errEl.textContent = "Informe seu e-mail ou @ e sua senha."; errEl.classList.remove("hidden"); }
      return;
    }

    if (btn) { btn.disabled = true; btn.textContent = "Entrando..."; }

    try {
      const senhaDerivada = await derivarSenhaCliente(senha);
      const res = await postHub({
        action: "contaLogin",
        identificador,
        password: senhaDerivada
      });

      if (!res.sucesso) {
        SoundFX.play("error");
        if (errEl) { errEl.textContent = res.erro || "E-mail/@ ou senha incorretos."; errEl.classList.remove("hidden"); }
        acionarShake(document.querySelector("#modalAuthLogin .modal-panel"));
        return;
      }

      salvarSessao(res.userToken, res.conta, manter);
      document.getElementById("formAuthLogin")?.reset();
      SoundFX.play("success");
      fecharModalSuave("modalAuthLogin");
      mostrarToast(`Bem-vinda de volta, ${res.conta.nome}!`, "sucesso");
    } catch (err) {
      SoundFX.play("error");
      if (errEl) { errEl.textContent = "Erro de conexão: " + err.message; errEl.classList.remove("hidden"); }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Entrar"; }
    }
  }

  async function enviarRecuperacao(evt) {
    if (evt) evt.preventDefault();
    const handle = (document.getElementById("authRecHandle")?.value || "").trim();
    const codigo = (document.getElementById("authRecCodigo")?.value || "").trim();
    const novoEmail = (document.getElementById("authRecEmail")?.value || "").trim();
    const novaSenha = document.getElementById("authRecSenha")?.value || "";
    const confirmar = document.getElementById("authRecConfirmar")?.value || "";
    const errEl = document.getElementById("authRecErro");
    const btn = document.getElementById("btnAuthRecEnviar");

    if (errEl) errEl.classList.add("hidden");

    if (novaSenha.length < 8) {
      SoundFX.play("error");
      if (errEl) { errEl.textContent = "A nova senha deve ter pelo menos 8 caracteres."; errEl.classList.remove("hidden"); }
      return;
    }
    if (novaSenha !== confirmar) {
      SoundFX.play("error");
      if (errEl) { errEl.textContent = "A confirmação de senha não confere."; errEl.classList.remove("hidden"); }
      return;
    }

    if (btn) { btn.disabled = true; btn.textContent = "Validando código..."; }

    try {
      const senhaDerivada = await derivarSenhaCliente(novaSenha);
      const res = await postHub({
        action: "contaConcluirRecuperacao",
        handle,
        codigo,
        novoEmail,
        novaSenha: senhaDerivada,
        confirmPassword: senhaDerivada
      });

      if (!res.sucesso) {
        SoundFX.play("error");
        if (errEl) { errEl.textContent = res.erro || "Não foi possível concluir a recuperação."; errEl.classList.remove("hidden"); }
        acionarShake(document.querySelector("#modalAuthRecuperacao .modal-panel"));
        return;
      }

      salvarSessao(res.userToken, res.conta, true);
      document.getElementById("formAuthRecuperacao")?.reset();
      SoundFX.play("success");
      fecharModalSuave("modalAuthRecuperacao");
      mostrarToast("Conta recuperada com sucesso! Bem-vinda de volta!", "sucesso");
    } catch (err) {
      SoundFX.play("error");
      if (errEl) { errEl.textContent = "Erro de conexão: " + err.message; errEl.classList.remove("hidden"); }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Concluir recuperação"; }
    }
  }

  async function sair() {
    SoundFX.play("back");
    const token = getToken();
    limparSessaoLocal();
    atualizarHeroConta();
    mostrarToast("Você saiu da sua conta.", "aviso");

    if (typeof PerfilUsuario !== "undefined" && typeof PerfilUsuario.fecharSeAberto === "function") {
      PerfilUsuario.fecharSeAberto();
    }

    if (token) {
      try {
        await postHub({ action: "contaLogout", userToken: token });
      } catch (e) {}
    }
  }

  function acessarPerfil() {
    SoundFX.play("click");
    if (!isLogado()) {
      abrirModalLogin();
      return;
    }
    if (typeof PerfilUsuario !== "undefined" && typeof PerfilUsuario.abrir === "function") {
      PerfilUsuario.abrir();
    } else {
      mostrarToast("Sessão ativa! A tela Meu Perfil será conectada na próxima etapa.", "sucesso");
    }
  }

  function init() {
    const c = getConta();
    aplicarTemaSite(getToken() && c && c.perfil ? c.perfil.temaSite : "light");
    atualizarHeroConta();
    if (getToken()) {
      validarSessaoSilenciosa();
    }
  }

  document.addEventListener("DOMContentLoaded", init);

  return {
    init,
    getToken,
    getConta,
    isLogado,
    postHub,
    derivarSenhaCliente,
    atualizarContaLocal,
    aplicarTemaSite,
    atualizarHeroConta,
    formatarWhatsappInput,
    abrirModalCadastro,
    abrirModalLogin,
    abrirModalRecuperacao,
    trocarParaLogin,
    trocarParaCadastro,
    trocarParaRecuperacao,
    enviarCadastro,
    enviarLogin,
    enviarRecuperacao,
    sair,
    acessarPerfil
  };
})();
