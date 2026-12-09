/* global window, document, EventSource, fetch, navigator */
/**
 * Controlador principal da interface web do Monitor Visual de Circuito.
 */
(function initApp() {
  const state = {
    snapshot: null,
    definicoes: [],
    valoresLocais: {},
    dirtyParams: new Set(),
    autoSendTimers: new Map(),
    eventSource: null,
    localEngine: null,
  };

  const dom = {
    headerDot: document.getElementById("header-dot"),
    statusSubtitle: document.getElementById("status-subtitle"),
    badgeFase: document.getElementById("badge-fase"),
    metricRx: document.getElementById("metric-rx"),
    btnModoHardware: document.getElementById("btn-modo-hardware"),
    btnModoSimulador: document.getElementById("btn-modo-simulador"),
    btnPlacaUno: document.getElementById("btn-placa-uno"),
    btnPlacaNano: document.getElementById("btn-placa-nano"),
    btnMotores2: document.getElementById("btn-motores-2"),
    btnMotores1: document.getElementById("btn-motores-1"),
    legendIn1: document.getElementById("legend-in1"),
    legendIn2: document.getElementById("legend-in2"),
    legendMotorB: document.getElementById("legend-motor-b"),
    pwmPanelTitle: document.getElementById("pwm-panel-title"),
    portCluster: document.getElementById("port-cluster"),
    selectPorta: document.getElementById("select-porta"),
    btnAtualizarPortas: document.getElementById("btn-atualizar-portas"),
    btnAlternarPorta: document.getElementById("btn-alternar-porta"),
    btnTema: document.getElementById("btn-tema"),

    simBar: document.getElementById("sim-bar"),
    simEmpurrarFrente: document.getElementById("sim-empurrar-frente"),
    simEmpurrarTras: document.getElementById("sim-empurrar-tras"),
    simLevantar: document.getElementById("sim-levantar"),
    simAnguloManual: document.getElementById("sim-angulo-manual"),
    simAnguloManualVal: document.getElementById("sim-angulo-manual-val"),
    simSoltarAngulo: document.getElementById("sim-soltar-angulo"),
    simFalhaInt: document.getElementById("sim-falha-int"),
    simFalhaI2c: document.getElementById("sim-falha-i2c"),
    simLimparFalha: document.getElementById("sim-limpar-falha"),

    circuitStage: document.getElementById("circuit-stage"),
    inspectorTag: document.getElementById("inspector-tag"),
    inspectorTitle: document.getElementById("inspector-title"),
    inspectorBody: document.getElementById("inspector-body"),
    inspectorMetrics: document.getElementById("inspector-metrics"),

    robotCanvas: document.getElementById("robot-canvas"),
    btnMarcarEquilibrio: document.getElementById("btn-marcar-equilibrio"),
    valAngulo: document.getElementById("val-angulo"),
    valAlvo: document.getElementById("val-alvo"),
    valErro: document.getElementById("val-erro"),
    valMotorResumo: document.getElementById("val-motor-resumo"),

    pwmCanvas: document.getElementById("pwm-canvas"),
    pwmPipelineNote: document.getElementById("pwm-pipeline-note"),
    barP: document.getElementById("bar-p"),
    barI: document.getElementById("bar-i"),
    barD: document.getElementById("bar-d"),
    barV: document.getElementById("bar-v"),
    numP: document.getElementById("num-p"),
    numI: document.getElementById("num-i"),
    numD: document.getElementById("num-d"),
    numV: document.getElementById("num-v"),

    scopeCanvas: document.getElementById("scope-canvas"),
    btnScopePausa: document.getElementById("btn-scope-pausa"),
    btnScopeLimpar: document.getElementById("btn-scope-limpar"),
    chkAng: document.getElementById("chk-ang"),
    chkAlvo: document.getElementById("chk-alvo"),
    chkMot: document.getElementById("chk-mot"),
    chkPid: document.getElementById("chk-pid"),
    chkD: document.getElementById("chk-d"),

    paramsGrid: document.getElementById("params-grid"),
    chkEnvioAuto: document.getElementById("chk-envio-auto"),
    btnLerValores: document.getElementById("btn-ler-valores"),
    btnToggleTelemetria: document.getElementById("btn-toggle-telemetria"),
    btnExportarCpp: document.getElementById("btn-exportar-cpp"),

    serialLog: document.getElementById("serial-log"),
    logCount: document.getElementById("log-count"),
    serialForm: document.getElementById("serial-form"),
    serialInput: document.getElementById("serial-input"),

    modalCpp: document.getElementById("modal-cpp"),
    cppCodePre: document.getElementById("cpp-code-pre"),
    btnFecharModal: document.getElementById("btn-fechar-modal"),
    btnCopiarCpp: document.getElementById("btn-copiar-cpp"),
    copyFeedback: document.getElementById("copy-feedback"),
  };

  function renderInspector(info) {
    dom.inspectorTag.textContent = info.tag;
    dom.inspectorTitle.textContent = info.title;
    dom.inspectorBody.textContent = info.body;
    dom.inspectorMetrics.innerHTML = "";
    for (const metric of info.metrics || []) {
      const span = document.createElement("span");
      span.className = "metric-chip";
      span.textContent = metric;
      dom.inspectorMetrics.appendChild(span);
    }
  }

  const circuitView = new window.CircuitView(dom.circuitStage, renderInspector);
  const robotView = new window.RobotView(dom.robotCanvas);
  const pwmWaveView = new window.PwmWaveView(dom.pwmCanvas);
  const scopeView = new window.TelemetryScope(dom.scopeCanvas);

  async function apiPost(url, body) {
    if (state.localEngine) {
      const eng = state.localEngine;
      if (url === "/api/modo") return eng.definirModo(body.modo);
      if (url === "/api/comando") return eng.enviarComando(body.comando);
      if (url === "/api/parametro") return eng.enviarParametro(body.nome, body.valor);
      if (url === "/api/simulador") return eng.acaoSimulador(body.acao, body.valor);
      if (url === "/api/porta") {
        if (body.pausar === true) {
          await eng.desconectarUsb(true);
          return { ok: true };
        }
        return eng.conectarUsb();
      }
      return { ok: false, mensagem: "Ação indisponível no modo web." };
    }
    try {
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return await resp.json();
    } catch (err) {
      return { ok: false, mensagem: String(err) };
    }
  }

  function updateDivergingBar(elBar, value, maxAbs) {
    const frac = Math.max(-1, Math.min(1, value / maxAbs));
    const widthPct = Math.abs(frac) * 50;
    const leftPct = frac >= 0 ? 50 : 50 - widthPct;
    elBar.style.left = `${leftPct.toFixed(1)}%`;
    elBar.style.width = `${widthPct.toFixed(1)}%`;
  }

  function updateReadouts(snap) {
    const e = snap.eletrico || {};
    const fase = snap.fase_firmware || "desconectado";
    const modo = snap.modo || "hardware";

    // Topbar status
    dom.btnModoHardware.classList.toggle("active", modo === "hardware");
    dom.btnModoSimulador.classList.toggle("active", modo === "simulador");
    dom.portCluster.classList.toggle("hidden", modo === "simulador");
    dom.simBar.classList.toggle("hidden", modo !== "simulador");

    const faseLabels = {
      equilibrando: "EQUILIBRANDO",
      caido: "CAÍDO · AGUARDANDO",
      calibrando: "CALIBRANDO GIRO",
      iniciando: "INICIANDO PLACA",
      erro: "FALHA DE SENSOR",
      desconectado: snap.conexao_pausada ? "PORTA LIBERADA" : "DESCONECTADO",
    };
    dom.badgeFase.textContent = faseLabels[fase] || fase.toUpperCase();
    dom.badgeFase.className = `badge ${fase}`;

    dom.headerDot.className = "pulse-dot";
    if (fase === "equilibrando") dom.headerDot.classList.add("ok");
    else if (fase === "calibrando" || fase === "iniciando" || fase === "caido") dom.headerDot.classList.add("warn");
    else if (fase === "erro") dom.headerDot.classList.add("err");

    if (modo === "simulador") {
      dom.statusSubtitle.textContent = `Simulador físico ativo · malha PID a ${e.taxa_int_hz || 200} Hz`;
    } else if (snap.porta_conectada) {
      dom.statusSubtitle.textContent = `Conectado em ${snap.porta_conectada} · 115200 baud · ${snap.total_pacotes_rx || 0} pacotes recebidos`;
    } else if (snap.web_serial_mode) {
      dom.statusSubtitle.textContent = snap.web_serial_suportada
        ? "Modo Web Serial (Chrome/Edge): clique em 'Conectar USB' para selecionar o Arduino"
        : "Navegador sem Web Serial API: use Chrome/Edge para USB ou teste no Simulador";
    } else if (snap.conexao_pausada) {
      dom.statusSubtitle.textContent = "Porta liberada para gravação pela Arduino IDE";
    } else if (snap.ultimo_erro_conexao) {
      dom.statusSubtitle.textContent = snap.ultimo_erro_conexao;
    } else {
      dom.statusSubtitle.textContent = "Procurando Arduino em /dev/ttyUSB* ou /dev/ttyACM*...";
    }

    dom.metricRx.textContent = `${(snap.taxa_rx_hz || 0).toFixed(1)} Hz`;
    if (snap.web_serial_mode) {
      dom.selectPorta.classList.add("hidden");
      dom.btnAtualizarPortas.classList.add("hidden");
      dom.btnAlternarPorta.textContent = snap.porta_conectada ? "Liberar porta" : "Conectar USB";
      dom.btnAlternarPorta.classList.toggle("accent", !snap.porta_conectada);
    } else {
      dom.selectPorta.classList.remove("hidden");
      dom.btnAtualizarPortas.classList.remove("hidden");
      dom.btnAlternarPorta.textContent = snap.conexao_pausada ? "Reconectar porta" : "Liberar porta";
      dom.btnAlternarPorta.classList.remove("accent");
    }
    dom.btnToggleTelemetria.textContent = `Telemetria: ${snap.telemetria_ligada === false ? "desligada" : "ligada"}`;

    // Portas disponíveis
    const portas = snap.portas_disponiveis || [];
    const currentSelection = snap.porta_desejada || snap.porta_conectada || "";
    const existingOptions = Array.from(dom.selectPorta.options).map((o) => o.value).join("|");
    const desiredOptions = ["", ...portas].join("|");
    if (existingOptions !== desiredOptions) {
      dom.selectPorta.innerHTML = "";
      const optAuto = document.createElement("option");
      optAuto.value = "";
      optAuto.textContent = portas.length ? `Automática (${portas[0]})` : "Nenhuma porta USB";
      dom.selectPorta.appendChild(optAuto);
      for (const porta of portas) {
        const opt = document.createElement("option");
        opt.value = porta;
        opt.textContent = porta;
        dom.selectPorta.appendChild(opt);
      }
    }
    dom.selectPorta.value = snap.porta_desejada || "";

    // Readouts numéricos do robô
    const ang = Number(e.angulo_deg || 0);
    const alvo = Number(e.alvo_efetivo_deg || 0);
    const erro = Number(e.erro_angulo_deg || 0);
    dom.valAngulo.textContent = `${ang >= 0 ? "+" : ""}${ang.toFixed(2)}°`;
    dom.valAlvo.textContent = `${alvo >= 0 ? "+" : ""}${alvo.toFixed(2)}°`;
    dom.valErro.textContent = `${erro >= 0 ? "+" : ""}${erro.toFixed(2)}°`;

    const sentidoRaw = e.sentido_motor || "parado";
    const sentidoTexto = sentidoRaw === "re" ? "ré" : sentidoRaw;
    dom.valMotorResumo.textContent = `${e.pwm_ativo || 0} · ${sentidoTexto}`;

    // Pipeline PWM e barras PID
    const cmdPid = Number(e.comando_pid || 0);
    const cmdMot = Number(e.comando_motor || 0);
    dom.pwmPipelineNote.textContent = `PID ${cmdPid >= 0 ? "+" : ""}${cmdPid.toFixed(0)} → Motor ${cmdMot >= 0 ? "+" : ""}${cmdMot.toFixed(0)} → PWM ${e.pwm_ativo || 0}`;

    const tP = Number(e.termo_P || 0);
    const tI = Number(e.termo_I || 0);
    const tD = Number(e.termo_D || 0);
    const tV = Number(e.termo_V || 0);

    updateDivergingBar(dom.barP, tP, 255);
    updateDivergingBar(dom.barI, tI, 120);
    updateDivergingBar(dom.barD, tD, 255);
    updateDivergingBar(dom.barV, tV, 10);

    dom.numP.textContent = `${tP >= 0 ? "+" : ""}${tP.toFixed(1)}`;
    dom.numI.textContent = `${tI >= 0 ? "+" : ""}${tI.toFixed(1)}`;
    dom.numD.textContent = `${tD >= 0 ? "+" : ""}${tD.toFixed(1)}`;
    dom.numV.textContent = `${tV >= 0 ? "+" : ""}${tV.toFixed(2)}°`;
  }

  function renderLogs(logs) {
    if (!Array.isArray(logs)) return;
    dom.logCount.textContent = String(logs.length);
    const atBottom = dom.serialLog.scrollTop + dom.serialLog.clientHeight >= dom.serialLog.scrollHeight - 24;
    dom.serialLog.innerHTML = "";
    for (const item of logs) {
      const row = document.createElement("div");
      row.className = `log-line ${item.nivel || "info"}`;
      const tm = document.createElement("span");
      tm.className = "log-time";
      tm.textContent = item.hora || "";
      const txt = document.createElement("span");
      txt.className = "log-text";
      txt.textContent = item.texto || "";
      row.appendChild(tm);
      row.appendChild(txt);
      dom.serialLog.appendChild(row);
    }
    if (atBottom) {
      dom.serialLog.scrollTop = dom.serialLog.scrollHeight;
    }
  }

  function sliderRangeFor(def) {
    const ranges = {
      kp: [0, 100],
      ki: [0, 300],
      kd: [0, 5],
      angulo_equilibrio: [-12, 12],
      angulo_queda: [5, 80],
      pwm_minimo: [0, 140],
      filtro_termo_d: [1, 100],
      kv: [0, 0.12],
      curva_motor: [0, 1],
      rampa_motor: [50, 6000],
      peso_giroscopio: [0.9, 1.0],
      divisor_amostragem: [1, 19],
      filtro_passa_baixas: [1, 6],
      escala_acelerometro: [0, 3],
    };
    return ranges[def.nome] || [def.minimo, def.maximo];
  }

  function buildParamsPanel(definicoes) {
    state.definicoes = definicoes;
    dom.paramsGrid.innerHTML = "";

    const secoes = ["Controle PID", "Suavização do motor", "Sensor MPU6050"];
    for (const secao of secoes) {
      const secBox = document.createElement("div");
      secBox.className = "param-section";
      const h3 = document.createElement("h3");
      h3.textContent = secao;
      secBox.appendChild(h3);

      for (const def of definicoes) {
        if (def.oculto || def.secao !== secao) continue;
        const card = document.createElement("div");
        card.className = "param-card";
        card.dataset.param = def.nome;

        const top = document.createElement("div");
        top.className = "param-top";

        const titleWrap = document.createElement("div");
        const label = document.createElement("span");
        label.className = "param-label";
        label.textContent = def.titulo;
        const code = document.createElement("span");
        code.className = "param-code";
        code.textContent = def.nome;
        titleWrap.appendChild(label);
        titleWrap.appendChild(code);

        const rightWrap = document.createElement("div");
        rightWrap.style.display = "inline-flex";
        rightWrap.style.alignItems = "center";
        rightWrap.style.gap = "8px";

        if (def.chave) {
          const sw = document.createElement("label");
          sw.className = "tech-switch";
          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.id = `toggle-${def.chave}`;
          cb.addEventListener("change", () => {
            const val = cb.checked ? 1 : 0;
            state.valoresLocais[def.chave] = val;
            apiPost("/api/parametro", { nome: def.chave, valor: val });
            card.classList.toggle("disabled-tech", !cb.checked);
          });
          const swTxt = document.createElement("span");
          swTxt.textContent = "ativo";
          sw.appendChild(cb);
          sw.appendChild(swTxt);
          rightWrap.appendChild(sw);
        }

        const sync = document.createElement("span");
        sync.className = "param-sync";
        sync.id = `sync-${def.nome}`;
        sync.textContent = "padrão";
        rightWrap.appendChild(sync);

        top.appendChild(titleWrap);
        top.appendChild(rightWrap);
        card.appendChild(top);

        // Controles (range + number/select + enviar)
        const ctrl = document.createElement("div");
        ctrl.className = "param-controls";

        const [sMin, sMax] = sliderRangeFor(def);
        const range = document.createElement("input");
        range.type = "range";
        range.id = `range-${def.nome}`;
        range.min = String(sMin);
        range.max = String(sMax);
        range.step = def.valores_permitidos.length ? "1" : String(def.passo);

        const num = document.createElement("input");
        num.type = "number";
        num.id = `num-${def.nome}`;
        num.min = String(def.minimo);
        num.max = String(def.maximo);
        num.step = String(def.passo);

        const sendBtn = document.createElement("button");
        sendBtn.className = "mini-btn";
        sendBtn.textContent = "Enviar";
        sendBtn.addEventListener("click", () => enviarParametroImediato(def.nome));

        const onLocalChange = (val) => {
          state.valoresLocais[def.nome] = val;
          state.dirtyParams.add(def.nome);
          sync.textContent = "alterado";
          sync.className = "param-sync dirty";
          if (dom.chkEnvioAuto.checked) {
            agendarEnvioParametro(def.nome);
          }
        };

        range.addEventListener("input", () => {
          let val = Number(range.value);
          if (def.valores_permitidos.length) {
            val = def.valores_permitidos[Math.round(val)] ?? def.valores_permitidos[0];
          }
          num.value = val.toFixed(def.casas_decimais);
          onLocalChange(val);
        });

        num.addEventListener("change", () => {
          let val = Number(num.value);
          if (Number.isNaN(val)) return;
          if (def.valores_permitidos.length) {
            const idx = def.valores_permitidos.reduce(
              (best, cur, i, arr) => (Math.abs(cur - val) < Math.abs(arr[best] - val) ? i : best),
              0
            );
            val = def.valores_permitidos[idx];
            range.value = String(idx);
          } else {
            val = Math.max(def.minimo, Math.min(def.maximo, val));
            range.value = String(Math.max(sMin, Math.min(sMax, val)));
          }
          num.value = val.toFixed(def.casas_decimais);
          onLocalChange(val);
        });

        ctrl.appendChild(range);
        ctrl.appendChild(num);
        ctrl.appendChild(sendBtn);
        card.appendChild(ctrl);

        const desc = document.createElement("div");
        desc.className = "param-desc";
        desc.textContent = def.descricao + (def.unidade ? ` (${def.unidade})` : "");
        card.appendChild(desc);

        secBox.appendChild(card);
      }

      dom.paramsGrid.appendChild(secBox);
    }
  }

  function agendarEnvioParametro(nome) {
    if (state.autoSendTimers.has(nome)) {
      window.clearTimeout(state.autoSendTimers.get(nome));
    }
    const timer = window.setTimeout(() => {
      state.autoSendTimers.delete(nome);
      enviarParametroImediato(nome);
    }, 180);
    state.autoSendTimers.set(nome, timer);
  }

  async function enviarParametroImediato(nome) {
    const val = state.valoresLocais[nome];
    if (typeof val !== "number") return;
    const res = await apiPost("/api/parametro", { nome, valor: val });
    if (res.ok) {
      state.dirtyParams.delete(nome);
    }
  }

  function syncParamsFromSnapshot(snap) {
    const params = snap.parametros || {};
    const confirmados = new Set(snap.parametros_confirmados || []);

    for (const def of state.definicoes) {
      if (def.oculto) {
        const cb = document.getElementById(`toggle-${def.nome}`);
        if (cb) {
          const ligado = Boolean(params[def.nome]);
          cb.checked = ligado;
          const card = cb.closest(".param-card");
          if (card) card.classList.toggle("disabled-tech", !ligado);
        }
        continue;
      }

      const val = Number(params[def.nome] ?? def.padrao);
      if (!state.dirtyParams.has(def.nome)) {
        state.valoresLocais[def.nome] = val;
        const num = document.getElementById(`num-${def.nome}`);
        const range = document.getElementById(`range-${def.nome}`);
        if (num && document.activeElement !== num) {
          num.value = val.toFixed(def.casas_decimais);
        }
        if (range && document.activeElement !== range) {
          if (def.valores_permitidos.length) {
            const idx = Math.max(0, def.valores_permitidos.indexOf(val));
            range.value = String(idx);
          } else {
            const [sMin, sMax] = sliderRangeFor(def);
            range.value = String(Math.max(sMin, Math.min(sMax, val)));
          }
        }
      }

      const sync = document.getElementById(`sync-${def.nome}`);
      if (sync && !state.dirtyParams.has(def.nome)) {
        if (confirmados.has(def.nome)) {
          sync.textContent = snap.modo === "simulador" ? "✓ simulador" : "✓ no robô";
          sync.className = "param-sync ok";
        } else {
          sync.textContent = "padrão";
          sync.className = "param-sync";
        }
      }
    }
  }

  function applyFullState(snap) {
    state.snapshot = snap;
    if (!state.definicoes.length && Array.isArray(snap.definicoes_parametros)) {
      buildParamsPanel(snap.definicoes_parametros);
    }
    syncParamsFromSnapshot(snap);
    updateReadouts(snap);
    renderLogs(snap.logs);
    circuitView.updateData(snap);
    robotView.updateData(snap);
    pwmWaveView.updateData(snap);
    if (Array.isArray(snap.historico)) {
      scopeView.setHistory(snap.historico);
    }
  }

  function applyTelemetryPacket(pkt) {
    if (!state.snapshot) return;
    state.snapshot.fase_firmware = pkt.fase_firmware;
    state.snapshot.falha_hardware = pkt.falha_hardware;
    state.snapshot.telemetria = pkt.telemetria;
    state.snapshot.eletrico = pkt.eletrico;
    state.snapshot.taxa_rx_hz = pkt.taxa_rx_hz;
    state.snapshot.total_pacotes_rx = pkt.total_pacotes_rx;
    state.snapshot.total_pacotes_tx = pkt.total_pacotes_tx;

    updateReadouts(state.snapshot);
    circuitView.updateData(state.snapshot);
    robotView.updateData(state.snapshot);
    pwmWaveView.updateData(state.snapshot);

    const e = pkt.eletrico || {};
    scopeView.pushSample({
      t: pkt.t,
      angulo: e.angulo_deg,
      alvo: e.alvo_efetivo_deg,
      comando_pid: e.comando_pid,
      comando_motor: e.comando_motor,
      termo_D: e.termo_D,
    });
  }

  function connectSse() {
    if (state.eventSource) {
      state.eventSource.close();
    }
    const es = new EventSource("/api/eventos");
    state.eventSource = es;

    es.addEventListener("estado", (ev) => {
      try {
        applyFullState(JSON.parse(ev.data));
      } catch (_err) {
        // ignora pacote malformado
      }
    });

    es.addEventListener("telemetria", (ev) => {
      try {
        applyTelemetryPacket(JSON.parse(ev.data));
      } catch (_err) {
        // ignora
      }
    });

    es.onerror = () => {
      dom.statusSubtitle.textContent = "Reconectando ao servidor local...";
    };
  }

  // ==================== EVENTOS DE UI ====================
  dom.btnModoHardware.addEventListener("click", () => apiPost("/api/modo", { modo: "hardware" }));
  dom.btnModoSimulador.addEventListener("click", () => apiPost("/api/modo", { modo: "simulador" }));

  dom.btnPlacaUno.addEventListener("click", () => {
    dom.btnPlacaUno.classList.add("active");
    dom.btnPlacaNano.classList.remove("active");
    circuitView.setBoardType("uno");
  });
  dom.btnPlacaNano.addEventListener("click", () => {
    dom.btnPlacaNano.classList.add("active");
    dom.btnPlacaUno.classList.remove("active");
    circuitView.setBoardType("nano");
  });

  function setMotorCountUi(count) {
    const isTwo = count === 2;
    dom.btnMotores2.classList.toggle("active", isTwo);
    dom.btnMotores1.classList.toggle("active", !isTwo);
    dom.legendIn1.textContent = isTwo ? "IN1/IN3 (D9/D3)" : "IN1 (D9)";
    dom.legendIn2.textContent = isTwo ? "IN2/IN4 (D10/D11)" : "IN2 (D10)";
    dom.legendMotorB.classList.toggle("hidden", !isTwo);
    dom.pwmPanelTitle.textContent = isTwo
      ? "Sinais PWM (D9/D10 · D3/D11) e Termos PID"
      : "Sinais PWM (D9 / D10) e Termos PID";
    circuitView.setMotorCount(count);
    pwmWaveView.setMotorCount(count);
  }
  dom.btnMotores2.addEventListener("click", () => setMotorCountUi(2));
  dom.btnMotores1.addEventListener("click", () => setMotorCountUi(1));

  dom.selectPorta.addEventListener("change", () => {
    apiPost("/api/porta", { porta: dom.selectPorta.value });
  });

  dom.btnAtualizarPortas.addEventListener("click", async () => {
    const resp = await fetch("/api/estado");
    const snap = await resp.json();
    applyFullState(snap);
  });

  dom.btnAlternarPorta.addEventListener("click", () => {
    if (state.localEngine) {
      if (state.snapshot && state.snapshot.porta_conectada) {
        apiPost("/api/porta", { pausar: true });
      } else {
        apiPost("/api/porta", { pausar: false });
      }
      return;
    }
    const pausada = Boolean(state.snapshot && state.snapshot.conexao_pausada);
    apiPost("/api/porta", { pausar: !pausada });
  });

  dom.btnTema.addEventListener("click", () => {
    const html = document.documentElement;
    const isLight = html.getAttribute("data-theme") === "light";
    html.setAttribute("data-theme", isLight ? "dark" : "light");
    dom.btnTema.textContent = isLight ? "☀" : "☾";
  });

  // Simulador
  dom.simEmpurrarFrente.addEventListener("click", () => apiPost("/api/simulador", { acao: "empurrar", valor: 38 }));
  dom.simEmpurrarTras.addEventListener("click", () => apiPost("/api/simulador", { acao: "empurrar", valor: -38 }));
  dom.simLevantar.addEventListener("click", () => {
    dom.simAnguloManualVal.textContent = "livre";
    apiPost("/api/simulador", { acao: "levantar" });
  });
  dom.simAnguloManual.addEventListener("input", () => {
    const ang = Number(dom.simAnguloManual.value);
    dom.simAnguloManualVal.textContent = `${ang >= 0 ? "+" : ""}${ang.toFixed(1)}°`;
    apiPost("/api/simulador", { acao: "angulo_manual", valor: ang });
  });
  dom.simSoltarAngulo.addEventListener("click", () => {
    dom.simAnguloManualVal.textContent = "livre";
    apiPost("/api/simulador", { acao: "angulo_manual", valor: null });
  });
  dom.simFalhaInt.addEventListener("click", () => apiPost("/api/simulador", { acao: "falha", valor: "int" }));
  dom.simFalhaI2c.addEventListener("click", () => apiPost("/api/simulador", { acao: "falha", valor: "i2c" }));
  dom.simLimparFalha.addEventListener("click", () => apiPost("/api/simulador", { acao: "falha", valor: null }));

  // Ações do robô
  dom.btnMarcarEquilibrio.addEventListener("click", () => apiPost("/api/comando", { comando: "marcar_equilibrio" }));
  dom.btnLerValores.addEventListener("click", () => apiPost("/api/comando", { comando: "valores" }));
  dom.btnToggleTelemetria.addEventListener("click", () => apiPost("/api/comando", { comando: "telemetria" }));

  // Osciloscópio
  dom.btnScopePausa.addEventListener("click", () => {
    scopeView.setPaused(!scopeView.paused);
    dom.btnScopePausa.textContent = scopeView.paused ? "Retomar" : "Pausar";
  });
  dom.btnScopeLimpar.addEventListener("click", () => scopeView.clear());

  const channelMap = [
    [dom.chkAng, "angulo"],
    [dom.chkAlvo, "alvo"],
    [dom.chkMot, "comando_motor"],
    [dom.chkPid, "comando_pid"],
    [dom.chkD, "termo_D"],
  ];
  for (const [chk, key] of channelMap) {
    chk.addEventListener("change", () => scopeView.setChannel(key, chk.checked));
  }

  // Abas inferiores
  for (const btn of document.querySelectorAll(".tab-btn")) {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.tab;
      for (const b of document.querySelectorAll(".tab-btn")) {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", String(active));
      }
      for (const pane of document.querySelectorAll(".tab-content")) {
        pane.classList.toggle("active", pane.id === targetId);
      }
    });
  }

  // Console serial
  dom.serialForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const cmd = dom.serialInput.value.trim();
    if (!cmd) return;
    dom.serialInput.value = "";
    await apiPost("/api/comando", { comando: cmd });
  });

  // Modal C++
  dom.btnExportarCpp.addEventListener("click", async () => {
    if (state.localEngine) {
      dom.cppCodePre.textContent = state.localEngine.exportarCpp();
      dom.copyFeedback.textContent = "";
      dom.modalCpp.classList.remove("hidden");
      return;
    }
    const resp = await fetch("/api/exportar-cpp");
    const data = await resp.json();
    dom.cppCodePre.textContent = data.codigo_cpp || "";
    dom.copyFeedback.textContent = "";
    dom.modalCpp.classList.remove("hidden");
  });
  dom.btnFecharModal.addEventListener("click", () => dom.modalCpp.classList.add("hidden"));
  dom.modalCpp.addEventListener("click", (ev) => {
    if (ev.target === dom.modalCpp) dom.modalCpp.classList.add("hidden");
  });
  dom.btnCopiarCpp.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(dom.cppCodePre.textContent || "");
      dom.copyFeedback.textContent = "Copiado para a área de transferência.";
    } catch (_err) {
      dom.copyFeedback.textContent = "Selecione o bloco acima para copiar manualmente.";
    }
  });

  // Loop de renderização 60 FPS
  function animate(now) {
    circuitView.tick(now);
    robotView.tick(now);
    pwmWaveView.tick(now);
    scopeView.render();
    window.requestAnimationFrame(animate);
  }

  // Detecta automaticamente se há servidor Python local ou se está em hospedagem estática (GitHub Pages / Web Serial)
  async function iniciarTransporte() {
    const isFile = window.location.protocol === "file:";
    if (!isFile) {
      try {
        const ctrl = new AbortController();
        const tid = window.setTimeout(() => ctrl.abort(), 1200);
        const resp = await fetch("./api/estado", { signal: ctrl.signal, cache: "no-store" });
        window.clearTimeout(tid);
        if (resp.ok) {
          const snap = await resp.json();
          if (snap && Array.isArray(snap.definicoes_parametros)) {
            applyFullState(snap);
            connectSse();
            return;
          }
        }
      } catch (_err) {
        // Sem backend Python: ativa motor local no navegador (Web Serial API + Simulador)
      }
    }
    state.localEngine = new window.BrowserEngine(applyFullState, applyTelemetryPacket);
  }

  iniciarTransporte();
  window.requestAnimationFrame(animate);
})();
