/* global window, navigator, TextDecoderStream, TextEncoderStream */
/**
 * Motor local 100% no navegador (Web Serial API + Simulador físico em JS).
 * Permite rodar a interface diretamente pelo GitHub Pages ou servidor estático
 * em qualquer PC (Windows, Linux, macOS ou Chromebook) sem instalar Python.
 */
(function initLocalEngineModule() {
  const LIMITE_TERMO_INTEGRAL = 120.0;
  const ANGULO_REARMAR = 3.0;
  const TENSAO_LOGICA_V = 5.0;
  const TENSAO_BATERIA_NOMINAL_V = 7.4;

  const TABELA_DLPF = {
    1: [188, 1.9, 184],
    2: [98, 2.8, 94],
    3: [42, 4.8, 44],
    4: [20, 8.3, 21],
    5: [10, 13.4, 10],
    6: [5, 18.6, 5],
  };

  function chaveBool(nome, variavel_cpp, titulo) {
    return {
      nome,
      titulo,
      secao: "Suavização do motor",
      casas_decimais: 0,
      passo: 1,
      minimo: 0,
      maximo: 1,
      padrao: 0,
      unidade: "",
      variavel_cpp,
      descricao: "Chave liga (1) ou desliga (0) da técnica correspondente.",
      valores_permitidos: [],
      chave: "",
      oculto: true,
    };
  }

  const DEFINICOES_PARAMETROS = [
    { nome: "kp", titulo: "Ganho proporcional (Kp)", secao: "Controle PID", casas_decimais: 2, passo: 0.5, minimo: 0, maximo: 1000, padrao: 20, unidade: "cmd/°", variavel_cpp: "float Kp", descricao: "Força aplicada proporcionalmente ao erro de inclinação atual em graus.", valores_permitidos: [], chave: "", oculto: false },
    { nome: "ki", titulo: "Ganho integral (Ki)", secao: "Controle PID", casas_decimais: 2, passo: 1, minimo: 0, maximo: 10000, padrao: 0, unidade: "cmd/(°·s)", variavel_cpp: "float Ki", descricao: "Soma o erro ao longo do tempo para compensar pequenos desvios constantes (limitado a ±120).", valores_permitidos: [], chave: "", oculto: false },
    { nome: "kd", titulo: "Ganho derivativo (Kd)", secao: "Controle PID", casas_decimais: 3, passo: 0.05, minimo: 0, maximo: 100, padrao: 0.8, unidade: "cmd/(°/s)", variavel_cpp: "float Kd", descricao: "Freio proporcional à velocidade angular medida pelo giroscópio para amortecer oscilações.", valores_permitidos: [], chave: "", oculto: false },
    { nome: "angulo_equilibrio", titulo: "Ângulo de equilíbrio", secao: "Controle PID", casas_decimais: 2, passo: 0.1, minimo: -35, maximo: 35, padrao: 0, unidade: "°", variavel_cpp: "float anguloDeEquilibrio", descricao: "Referência central em graus que o robô tenta manter (positivo = inclinado para a frente).", valores_permitidos: [], chave: "", oculto: false },
    { nome: "angulo_queda", titulo: "Ângulo limite de queda", secao: "Controle PID", casas_decimais: 1, passo: 1, minimo: 5, maximo: 80, padrao: 35, unidade: "°", variavel_cpp: "float anguloDeQueda", descricao: "Inclinação máxima tolerada antes de cortar a potência do motor por segurança.", valores_permitidos: [], chave: "", oculto: false },
    { nome: "pwm_minimo", titulo: "PWM mínimo (zona morta)", secao: "Controle PID", casas_decimais: 0, passo: 1, minimo: 0, maximo: 254, padrao: 40, unidade: "PWM", variavel_cpp: "int pwmMinimo", descricao: "Menor valor de modulação por largura de pulso (0 a 255) necessário para vencer o atrito da caixa de redução.", valores_permitidos: [], chave: "", oculto: false },
    { nome: "filtro_termo_d", titulo: "Filtro passa-baixas no termo D", secao: "Suavização do motor", casas_decimais: 1, passo: 1, minimo: 1, maximo: 150, padrao: 25, unidade: "Hz", variavel_cpp: "float frequenciaDoFiltroDoTermoD", descricao: "Frequência de corte do filtro de primeira ordem aplicado apenas à velocidade angular do termo derivativo.", valores_permitidos: [], chave: "usar_filtro_d", oculto: false },
    { nome: "kv", titulo: "Laço de velocidade (Kv)", secao: "Suavização do motor", casas_decimais: 3, passo: 0.005, minimo: 0, maximo: 0.5, padrao: 0.02, unidade: "°/cmd", variavel_cpp: "float Kv", descricao: "Inclina o alvo no sentido oposto ao movimento estimado para frear o robô sem usar encoder.", valores_permitidos: [], chave: "usar_laco_velocidade", oculto: false },
    { nome: "curva_motor", titulo: "Curva cúbica do motor", secao: "Suavização do motor", casas_decimais: 2, passo: 0.05, minimo: 0, maximo: 1, padrao: 0.5, unidade: "", variavel_cpp: "float curvaDoMotor", descricao: "Suaviza comandos pequenos perto do equilíbrio mantendo força total perto de ±255.", valores_permitidos: [], chave: "usar_curva", oculto: false },
    { nome: "rampa_motor", titulo: "Rampa do motor (slew-rate)", secao: "Suavização do motor", casas_decimais: 0, passo: 100, minimo: 50, maximo: 20000, padrao: 1500, unidade: "PWM/s", variavel_cpp: "float rampaDoMotor", descricao: "Taxa máxima de variação do comando do motor por segundo para reduzir picos de corrente e folgas.", valores_permitidos: [], chave: "usar_rampa", oculto: false },
    chaveBool("usar_filtro_d", "bool usarFiltroNoTermoD", "Usar filtro no termo D"),
    chaveBool("usar_laco_velocidade", "bool usarLacoDeVelocidade", "Usar laço de velocidade"),
    chaveBool("usar_curva", "bool usarCurva", "Usar curva cúbica"),
    chaveBool("usar_rampa", "bool usarRampa", "Usar rampa do motor"),
    { nome: "peso_giroscopio", titulo: "Peso do giroscópio", secao: "Sensor MPU6050", casas_decimais: 3, passo: 0.005, minimo: 0, maximo: 1, padrao: 0.98, unidade: "", variavel_cpp: "float pesoDoGiroscopio", descricao: "Fração do giroscópio no filtro complementar (o restante vem do acelerômetro).", valores_permitidos: [], chave: "", oculto: false },
    { nome: "divisor_amostragem", titulo: "Divisor de amostragem (SMPLRT_DIV)", secao: "Sensor MPU6050", casas_decimais: 0, passo: 1, minimo: 1, maximo: 19, padrao: 4, unidade: "", variavel_cpp: "uint8_t divisorDeAmostragem", descricao: "Define a taxa de interrupções no pino D2: frequência = 1000 / (1 + divisor) em Hz.", valores_permitidos: [], chave: "", oculto: false },
    { nome: "filtro_passa_baixas", titulo: "Filtro interno do MPU6050 (DLPF)", secao: "Sensor MPU6050", casas_decimais: 0, passo: 1, minimo: 1, maximo: 6, padrao: 3, unidade: "", variavel_cpp: "uint8_t filtroPassaBaixas", descricao: "Filtro digital de hardware do sensor: 1 = 188 Hz (rápido) até 6 = 5 Hz (mais filtrado e atrasado).", valores_permitidos: [], chave: "", oculto: false },
    { nome: "escala_acelerometro", titulo: "Escala do acelerômetro", secao: "Sensor MPU6050", casas_decimais: 0, passo: 1, minimo: 2, maximo: 16, padrao: 2, unidade: "g", variavel_cpp: "uint8_t escalaDoAcelerometroEmG", descricao: "Faixa máxima de medição do acelerômetro: ±2, ±4, ±8 ou ±16 g.", valores_permitidos: [2, 4, 8, 16], chave: "", oculto: false },
  ];

  const PARAM_POR_NOME = Object.fromEntries(DEFINICOES_PARAMETROS.map((p) => [p.nome, p]));

  function valoresPadrao() {
    const out = {};
    for (const p of DEFINICOES_PARAMETROS) out[p.nome] = p.padrao;
    return out;
  }

  function limitarParam(def, valor) {
    if (def.valores_permitidos.length) {
      return def.valores_permitidos.reduce((best, cur) =>
        Math.abs(cur - valor) < Math.abs(best - valor) ? cur : best
      );
    }
    const clamped = Math.max(def.minimo, Math.min(def.maximo, valor));
    return Number(clamped.toFixed(def.casas_decimais));
  }

  function mapearPwmArduino(comandoMotor, pwmMinimo) {
    const forca = Math.trunc(Math.abs(comandoMotor));
    if (forca <= 0) return [0, 0, "parado"];
    const f = Math.min(255, forca);
    const pMin = Math.max(0, Math.min(254, Math.trunc(pwmMinimo)));
    const pwm = Math.max(0, Math.min(255, Math.floor(((f - 1) * (255 - pMin)) / 254) + pMin));
    return comandoMotor > 0 ? [pwm, 0, "frente"] : [0, pwm, "re"];
  }

  function calcularEstadoEletrico(tel, params, fase, falha) {
    const comandoMotor = Number(tel.comando_motor || 0);
    const comandoPid = Number(tel.comando_pid ?? comandoMotor);
    const angulo = Number(tel.angulo || 0);
    const anguloEq = Number(tel.angulo_equilibrio ?? params.angulo_equilibrio ?? 0);
    const termoP = Number(tel.termo_P || 0);
    const termoI = Number(tel.termo_I || 0);
    const termoD = Number(tel.termo_D || 0);
    const termoV = Number(tel.termo_V || 0);

    const pwmMinimo = Math.trunc(params.pwm_minimo ?? 40);
    const divisor = Math.max(1, Math.min(19, Math.trunc(params.divisor_amostragem ?? 4)));
    const dlpfCod = Math.max(1, Math.min(6, Math.trunc(params.filtro_passa_baixas ?? 3)));
    const [dlpfGiro, dlpfAtraso, dlpfAcel] = TABELA_DLPF[dlpfCod];
    const kd = Number(params.kd ?? 0.8);

    const [pwmIn1, pwmIn2, sentido] = fase === "equilibrando"
      ? mapearPwmArduino(comandoMotor, pwmMinimo)
      : [0, 0, "parado"];

    const dutyIn1 = Number(((pwmIn1 / 255) * 100).toFixed(1));
    const dutyIn2 = Number(((pwmIn2 / 255) * 100).toFixed(1));
    const pwmAtivo = Math.max(pwmIn1, pwmIn2);
    const tensaoD9 = Number(((pwmIn1 / 255) * TENSAO_LOGICA_V).toFixed(2));
    const tensaoD10 = Number(((pwmIn2 / 255) * TENSAO_LOGICA_V).toFixed(2));
    const tensaoMotor = Number((((pwmIn1 - pwmIn2) / 255) * TENSAO_BATERIA_NOMINAL_V).toFixed(2));

    const taxaIntHz = Number((1000 / (1 + divisor)).toFixed(1));
    const alvoEfetivo = anguloEq + termoV;
    const erro = angulo - alvoEfetivo;
    const omegaEst = Math.abs(kd) > 1e-6 ? termoD / kd : 0;

    let ledD13 = "apagado";
    if (falha) ledD13 = "erro";
    else if (fase === "calibrando") ledD13 = "piscando";
    else if (fase === "equilibrando") ledD13 = "aceso";

    const modoPonte = sentido === "frente" ? "frente" : sentido === "re" ? "re" : "roda_livre";
    return {
      angulo_deg: Number(angulo.toFixed(2)),
      angulo_equilibrio_deg: Number(anguloEq.toFixed(2)),
      alvo_efetivo_deg: Number(alvoEfetivo.toFixed(2)),
      erro_angulo_deg: Number(erro.toFixed(2)),
      velocidade_angular_dps: Number(omegaEst.toFixed(1)),
      termo_P: Number(termoP.toFixed(1)),
      termo_I: Number(termoI.toFixed(1)),
      termo_D: Number(termoD.toFixed(1)),
      termo_V: Number(termoV.toFixed(2)),
      comando_pid: Number(comandoPid.toFixed(1)),
      comando_motor: Number(comandoMotor.toFixed(1)),
      pwm_in1: pwmIn1,
      pwm_in2: pwmIn2,
      pwm_in3: pwmIn1,
      pwm_in4: pwmIn2,
      pwm_ativo: pwmAtivo,
      duty_in1_pct: dutyIn1,
      duty_in2_pct: dutyIn2,
      duty_in3_pct: dutyIn1,
      duty_in4_pct: dutyIn2,
      tensao_d9_v: tensaoD9,
      tensao_d10_v: tensaoD10,
      tensao_d3_v: tensaoD9,
      tensao_d11_v: tensaoD10,
      tensao_bateria_v: TENSAO_BATERIA_NOMINAL_V,
      tensao_motor_v: tensaoMotor,
      sentido_motor: sentido,
      ponte_h: { modo: modoPonte, q1: sentido === "frente", q4: sentido === "frente", q2: sentido === "re", q3: sentido === "re" },
      ponte_h_b: { modo: modoPonte, q5: sentido === "frente", q8: sentido === "frente", q6: sentido === "re", q7: sentido === "re" },
      taxa_int_hz: taxaIntHz,
      periodo_amostragem_ms: 1 + divisor,
      i2c_clock_khz: 400,
      dlpf_giro_hz: dlpfGiro,
      dlpf_acel_hz: dlpfAcel,
      dlpf_atraso_ms: dlpfAtraso,
      led_d13: ledD13,
      falha_hardware: falha,
    };
  }

  function extrairParesAjuste(linha) {
    const ajustes = {};
    let telemetriaLigada = null;
    const regex = /(\w+)=(\S+)/g;
    let m;
    while ((m = regex.exec(linha)) !== null) {
      const [, nome, valTxt] = m;
      if (nome === "telemetria") {
        telemetriaLigada = valTxt === "ligada";
      } else if (PARAM_POR_NOME[nome]) {
        const num = Number(valTxt);
        if (!Number.isNaN(num)) ajustes[nome] = num;
      }
    }
    return { ajustes, telemetriaLigada };
  }

  function analisarLinhaSerial(linha) {
    const texto = linha.trim();
    if (!texto) return { tipo: "vazia" };

    if (texto.startsWith("angulo:")) {
      const dados = {};
      for (const par of texto.split(",")) {
        const idx = par.indexOf(":");
        if (idx < 0) continue;
        const k = par.slice(0, idx).trim();
        const v = Number(par.slice(idx + 1).trim());
        if (!Number.isNaN(v)) dados[k] = v;
      }
      if (Object.keys(dados).length) return { tipo: "telemetria", dados };
    }

    if (texto.startsWith("# kp=")) {
      const { ajustes, telemetriaLigada } = extrairParesAjuste(texto);
      return { tipo: "ajustes", ajustes, telemetriaLigada, completa: texto.includes("telemetria=") };
    }

    if (texto.startsWith("# ok ")) {
      const { ajustes, telemetriaLigada } = extrairParesAjuste(texto);
      return { tipo: "confirmacao", ajustes, telemetriaLigada };
    }

    if (texto.startsWith("#")) {
      const corpo = texto.replace(/^#\s*/, "").trim();
      const ev = { tipo: "mensagem", texto: corpo, nivel: "info" };
      if (corpo.startsWith("Robo equilibrista iniciando")) {
        ev.fase = "iniciando";
        ev.limparFalha = true;
      } else if (corpo.startsWith("Calibrando o giroscopio")) {
        ev.fase = "calibrando";
      } else if (corpo.startsWith("Desvio do giroscopio:")) {
        const m = corpo.match(/([-+]?\d+(?:\.\d+)?)/);
        if (m) ev.desvio = Number(m[1]);
      } else if (corpo.startsWith("Coloque o robo em pe")) {
        ev.fase = "caido";
      } else if (corpo.startsWith("Em pe")) {
        ev.fase = "equilibrando";
        ev.limparFalha = true;
        ev.nivel = "sucesso";
      } else if (corpo.startsWith("Caiu")) {
        ev.fase = "caido";
        ev.nivel = "aviso";
      } else if (corpo.includes("INT") && (corpo.startsWith("ERRO") || corpo.startsWith("Falha"))) {
        ev.fase = "erro";
        ev.falhaHardware = "int";
        ev.nivel = "erro";
      } else if (corpo.includes("MPU6050") && (corpo.startsWith("ERRO") || corpo.startsWith("Falha"))) {
        ev.fase = "erro";
        ev.falhaHardware = "i2c";
        ev.nivel = "erro";
      } else if (/^(ERRO|Falha|Comando desconhecido|Faltou)/.test(corpo)) {
        ev.nivel = "erro";
      }
      return ev;
    }

    return { tipo: "bruta", texto };
  }

  function gerarTrechoCpp(valores) {
    const linhas = ["// Valores exportados pelo Monitor Visual do Robô Equilibrista"];
    for (const p of DEFINICOES_PARAMETROS) {
      const val = Number(valores[p.nome] ?? p.padrao);
      const txt = p.variavel_cpp.startsWith("bool ")
        ? (val ? "true" : "false")
        : val.toFixed(p.casas_decimais);
      linhas.push(`${p.variavel_cpp} = ${txt};`);
    }
    return linhas.join("\n");
  }

  function horaAtual() {
    return new Date().toTimeString().slice(0, 8);
  }

  /**
   * Simulador físico de pêndulo invertido em JavaScript (fiel ao simulador.py).
   */
  class SimuladorJS {
    constructor() {
      this.parametros = valoresPadrao();
      this.telemetriaLigada = true;
      this.fase = "equilibrando";
      this.falhaHardware = null;
      this.desvioGiro = 0.42;
      this.angulo = 1.2;
      this.velAngular = 0;
      this.velRoda = 0;
      this.anguloManual = null;
      this.termoI = 0;
      this.velFiltD = 0;
      this.velEst = 0;
      this.ultimoCmd = 0;
      this.ultimoCmdPid = 0;
      this.ultimoP = 0;
      this.ultimoD = 0;
      this.ultimoV = 0;
      this.ultimoTs = performance.now() / 1000;
    }

    reiniciar(ang = 1.2) {
      this.angulo = ang;
      this.velAngular = 0;
      this.velRoda = 0;
      this.anguloManual = null;
      this.termoI = 0;
      this.velFiltD = 0;
      this.velEst = 0;
      this.ultimoCmd = 0;
      this.ultimoCmdPid = 0;
      this.falhaHardware = null;
      this.fase = "equilibrando";
    }

    avancar() {
      const agora = performance.now() / 1000;
      const dtTotal = Math.max(0.005, Math.min(0.15, agora - this.ultimoTs));
      this.ultimoTs = agora;
      const div = Math.max(1, Math.min(19, Math.trunc(this.parametros.divisor_amostragem ?? 4)));
      const dtPasso = (1 + div) / 1000;
      const passos = Math.max(1, Math.min(40, Math.round(dtTotal / dtPasso)));
      const dt = dtTotal / passos;

      for (let i = 0; i < passos; i++) this._umPasso(dt);

      const telemetria = {
        angulo: Number(this.angulo.toFixed(2)),
        angulo_equilibrio: Number(this.parametros.angulo_equilibrio.toFixed(2)),
        termo_P: Number(this.ultimoP.toFixed(1)),
        termo_I: Number(this.termoI.toFixed(1)),
        termo_D: Number(this.ultimoD.toFixed(1)),
        termo_V: Number(this.ultimoV.toFixed(2)),
        comando_pid: Math.round(this.ultimoCmdPid),
        comando_motor: Math.round(this.ultimoCmd),
      };
      const eletrico = calcularEstadoEletrico(telemetria, this.parametros, this.fase, this.falhaHardware);
      return { telemetria, eletrico };
    }

    _umPasso(dt) {
      if (this.falhaHardware) {
        this.ultimoCmd = 0;
        this.ultimoCmdPid = 0;
        this.ultimoP = 0;
        this.ultimoD = 0;
        return;
      }
      const eq = this.parametros.angulo_equilibrio;
      const queda = this.parametros.angulo_queda;
      const dist = Math.abs(this.angulo - eq);

      if (this.fase === "equilibrando") {
        if (dist > queda) {
          this.fase = "caido";
          this.ultimoCmd = 0;
          this.ultimoCmdPid = 0;
        } else {
          const cmdPid = this._pid(dt);
          this.ultimoCmd = this._suavizar(cmdPid, dt);
          const alfaV = dt / (dt + 0.3);
          this.velEst += alfaV * (this.ultimoCmd - this.velEst);
        }
      } else if (dist < ANGULO_REARMAR) {
        this.termoI = 0;
        this.velEst = 0;
        this.velFiltD = this.velAngular;
        this.fase = "equilibrando";
      } else {
        this.ultimoCmd = 0;
        this.ultimoCmdPid = 0;
        this.ultimoP = 0;
        this.ultimoD = 0;
      }

      if (this.anguloManual !== null) {
        this.angulo = this.anguloManual;
        this.velAngular = 0;
        return;
      }

      const alfaMot = dt / (dt + 0.045);
      this.velRoda += alfaMot * (this.ultimoCmd - this.velRoda);
      const rad = (this.angulo * Math.PI) / 180;
      const ruido = (Math.random() - 0.5) * 0.7;
      const acel = 260 * Math.sin(rad) - 2.15 * this.velRoda - 0.45 * this.velAngular + ruido;
      this.velAngular += acel * dt;
      this.angulo += this.velAngular * dt;
      if (this.angulo > 72) { this.angulo = 72; this.velAngular = Math.min(0, -0.15 * this.velAngular); }
      if (this.angulo < -72) { this.angulo = -72; this.velAngular = Math.max(0, -0.15 * this.velAngular); }
    }

    _pid(dt) {
      let corr = 0;
      if (this.parametros.usar_laco_velocidade) {
        corr = Math.max(-10, Math.min(10, -this.parametros.kv * this.velEst));
      }
      this.ultimoV = corr;
      const erro = this.angulo - (this.parametros.angulo_equilibrio + corr);
      const p = this.parametros.kp * erro;
      this.termoI = Math.max(-LIMITE_TERMO_INTEGRAL, Math.min(LIMITE_TERMO_INTEGRAL, this.termoI + this.parametros.ki * erro * dt));
      let velD = this.velAngular;
      if (this.parametros.usar_filtro_d) {
        const tau = 1 / (2 * Math.PI * Math.max(1, this.parametros.filtro_termo_d));
        const alfa = dt / (dt + tau);
        this.velFiltD += alfa * (velD - this.velFiltD);
        velD = this.velFiltD;
      } else {
        this.velFiltD = velD;
      }
      const d = this.parametros.kd * velD;
      this.ultimoP = p;
      this.ultimoD = d;
      const cmd = Math.max(-255, Math.min(255, p + this.termoI + d));
      this.ultimoCmdPid = cmd;
      return cmd;
    }

    _suavizar(cmd, dt) {
      let out = cmd;
      if (this.parametros.usar_curva) {
        const c = this.parametros.curva_motor;
        const x = Math.abs(out) / 255;
        const y = (1 - c) * x + c * x * x * x;
        out = (out < 0 ? -y : y) * 255;
      }
      if (this.parametros.usar_rampa) {
        const dMax = this.parametros.rampa_motor * dt;
        out = Math.max(this.ultimoCmd - dMax, Math.min(this.ultimoCmd + dMax, out));
      }
      return out;
    }
  }

  /**
   * Gerenciador Web Serial + Simulador para execução 100% no navegador.
   */
  class BrowserEngine {
    constructor(onEstado, onTelemetria) {
      this.onEstado = onEstado;
      this.onTelemetria = onTelemetria;
      this.webSerialSuportada = Boolean("serial" in navigator);
      this.modo = "hardware";
      this.port = null;
      this.reader = null;
      this.writer = null;
      this.readableClosed = null;
      this.writableClosed = null;
      this.portaNome = null;
      this.conexaoPausada = false;
      this.ultimoErro = "";

      this.fase = "desconectado";
      this.falha = null;
      this.desvioGiro = null;
      this.telemetriaLigada = true;
      this.parametros = valoresPadrao();
      this.confirmados = new Set();
      this.telemetria = { angulo: 0, angulo_equilibrio: 0, termo_P: 0, termo_I: 0, termo_D: 0, termo_V: 0, comando_pid: 0, comando_motor: 0 };
      this.eletrico = calcularEstadoEletrico(this.telemetria, this.parametros, this.fase, this.falha);
      this.historico = [];
      this.logs = [];
      this.rxTimes = [];
      this.totalRx = 0;
      this.totalTx = 0;

      this.sim = new SimuladorJS();
      this.simTimer = null;
      this.valoresTimer = null;
      this.filaCmd = [];
      this.despachando = false;

      if (this.webSerialSuportada) {
        this._log("info", "Modo Web ativo (Web Serial API). Clique em 'Conectar USB' para selecionar a porta do Arduino.");
      } else {
        this._log("aviso", "Este navegador não suporta Web Serial API (use Chrome ou Edge para USB). Modo Simulador disponível.");
      }
      this._emitEstado();
    }

    snapshot() {
      return {
        modo: this.modo,
        web_serial_mode: true,
        web_serial_suportada: this.webSerialSuportada,
        porta_conectada: this.portaNome,
        porta_desejada: null,
        portas_disponiveis: this.portaNome ? [this.portaNome] : [],
        conexao_pausada: this.conexaoPausada,
        ultimo_erro_conexao: this.ultimoErro,
        fase_firmware: this.fase,
        falha_hardware: this.falha,
        desvio_giroscopio_dps: this.desvioGiro,
        telemetria_ligada: this.telemetriaLigada,
        parametros: { ...this.parametros },
        parametros_confirmados: Array.from(this.confirmados),
        definicoes_parametros: DEFINICOES_PARAMETROS,
        telemetria: { ...this.telemetria },
        eletrico: { ...this.eletrico },
        taxa_rx_hz: this._taxaRx(),
        total_pacotes_rx: this.totalRx,
        total_pacotes_tx: this.totalTx,
        historico: this.historico,
        logs: this.logs,
        codigo_cpp: gerarTrechoCpp(this.parametros),
      };
    }

    _taxaRx() {
      const agora = performance.now() / 1000;
      while (this.rxTimes.length && agora - this.rxTimes[0] > 2.5) this.rxTimes.shift();
      if (this.rxTimes.length < 2) return 0;
      const span = this.rxTimes[this.rxTimes.length - 1] - this.rxTimes[0];
      return span > 0.05 ? Number(((this.rxTimes.length - 1) / span).toFixed(1)) : 0;
    }

    _log(nivel, texto) {
      this.logs.push({ hora: horaAtual(), nivel, texto });
      if (this.logs.length > 150) this.logs.shift();
    }

    _emitEstado() {
      this.onEstado(this.snapshot());
    }

    async conectarUsb() {
      if (!this.webSerialSuportada) {
        this.ultimoErro = "Use Google Chrome ou Microsoft Edge para conectar via USB direto no navegador.";
        this._log("erro", this.ultimoErro);
        this._emitEstado();
        return { ok: false, mensagem: this.ultimoErro };
      }
      await this.desconectarUsb(false);
      this.modo = "hardware";
      this._pararSimulador();

      try {
        const port = await navigator.serial.requestPort();
        await port.open({ baudRate: 115200 });
        this.port = port;
        const info = port.getInfo ? port.getInfo() : {};
        const vid = info.usbVendorId ? info.usbVendorId.toString(16).padStart(4, "0") : null;
        const pid = info.usbProductId ? info.usbProductId.toString(16).padStart(4, "0") : null;
        this.portaNome = vid && pid ? `USB (${vid}:${pid})` : "Arduino USB";
        this.conexaoPausada = false;
        this.ultimoErro = "";
        this.fase = "iniciando";
        this.falha = null;
        this.desvioGiro = null;
        this.confirmados.clear();

        const encoder = new TextEncoderStream();
        this.writableClosed = encoder.readable.pipeTo(port.writable);
        this.writer = encoder.writable.getWriter();

        const decoder = new TextDecoderStream();
        this.readableClosed = port.readable.pipeTo(decoder.writable);
        this.reader = decoder.readable.getReader();

        this._log("sucesso", `Conectado em ${this.portaNome} a 115200 baud. Aguardando placa iniciar...`);
        this._emitEstado();

        // Pede 'valores' após 3,8 s caso a placa não tenha se anunciado sozinha
        this.valoresTimer = window.setTimeout(() => {
          if (this.port && this.confirmados.size === 0) {
            this.enviarComando("valores");
          }
        }, 3800);

        this._lerLoop();
        return { ok: true };
      } catch (err) {
        if (err && err.name === "NotFoundError") {
          return { ok: false, mensagem: "Seleção de porta cancelada." };
        }
        this.ultimoErro = `Erro ao abrir USB: ${err.message || err}`;
        this._log("erro", this.ultimoErro);
        this._emitEstado();
        return { ok: false, mensagem: this.ultimoErro };
      }
    }

    async desconectarUsb(avisar = true) {
      if (this.valoresTimer) {
        window.clearTimeout(this.valoresTimer);
        this.valoresTimer = null;
      }
      try { if (this.reader) await this.reader.cancel(); } catch (_e) {}
      try { if (this.readableClosed) await this.readableClosed.catch(() => {}); } catch (_e) {}
      try { if (this.writer) await this.writer.close(); } catch (_e) {}
      try { if (this.writableClosed) await this.writableClosed.catch(() => {}); } catch (_e) {}
      try { if (this.port) await this.port.close(); } catch (_e) {}

      this.port = null;
      this.reader = null;
      this.writer = null;
      this.readableClosed = null;
      this.writableClosed = null;
      this.portaNome = null;
      this.filaCmd = [];

      if (avisar) {
        this.conexaoPausada = true;
        this.fase = "desconectado";
        this._log("aviso", "Porta USB liberada: você já pode gravar código pela Arduino IDE.");
        this._emitEstado();
      }
    }

    async _lerLoop() {
      let buffer = "";
      try {
        while (this.reader) {
          const { value, done } = await this.reader.read();
          if (done) break;
          if (!value) continue;
          buffer += value;
          const linhas = buffer.split("\n");
          buffer = linhas.pop() || "";
          for (const linha of linhas) {
            this._tratarLinha(linha.replace(/\r$/, ""));
          }
        }
      } catch (_err) {
        if (this.port) {
          this._log("erro", "Conexão USB encerrada.");
        }
      } finally {
        if (this.port) {
          await this.desconectarUsb(false);
          this.fase = "desconectado";
          this._emitEstado();
        }
      }
    }

    _tratarLinha(linha) {
      const a = analisarLinhaSerial(linha);
      if (a.tipo === "vazia") return;

      if (a.tipo === "telemetria") {
        Object.assign(this.telemetria, a.dados);
        this.telemetriaLigada = true;
        if (this.fase === "desconectado" || this.fase === "iniciando" || this.fase === "calibrando") {
          const ativo = Math.abs(this.telemetria.comando_motor || 0) > 0 || Math.abs(this.telemetria.termo_P || 0) > 0;
          this.fase = ativo ? "equilibrando" : "caido";
        }
        this.eletrico = calcularEstadoEletrico(this.telemetria, this.parametros, this.fase, this.falha);
        this._registrarPonto();
        this.onTelemetria({
          t: Date.now() / 1000,
          fase_firmware: this.fase,
          falha_hardware: this.falha,
          telemetria: { ...this.telemetria },
          eletrico: { ...this.eletrico },
          taxa_rx_hz: this._taxaRx(),
          total_pacotes_rx: this.totalRx,
          total_pacotes_tx: this.totalTx,
        });
        return;
      }

      if (a.tipo === "ajustes") {
        for (const [k, v] of Object.entries(a.ajustes)) {
          this.parametros[k] = v;
          this.confirmados.add(k);
        }
        if (a.telemetriaLigada !== null) this.telemetriaLigada = a.telemetriaLigada;
        if (a.completa) this._log("sucesso", "Parâmetros sincronizados diretamente com o Arduino.");
        this.eletrico = calcularEstadoEletrico(this.telemetria, this.parametros, this.fase, this.falha);
        this._emitEstado();
        return;
      }

      if (a.tipo === "confirmacao") {
        const pares = [];
        for (const [k, v] of Object.entries(a.ajustes)) {
          this.parametros[k] = v;
          this.confirmados.add(k);
          pares.push(`${k}=${v.toFixed(PARAM_POR_NOME[k].casas_decimais)}`);
        }
        if (a.telemetriaLigada !== null) {
          this.telemetriaLigada = a.telemetriaLigada;
          pares.push(`telemetria=${this.telemetriaLigada ? "ligada" : "desligada"}`);
        }
        if (pares.length) this._log("sucesso", `Confirmado pelo robô: ${pares.join(", ")}`);
        this.eletrico = calcularEstadoEletrico(this.telemetria, this.parametros, this.fase, this.falha);
        this._emitEstado();
        return;
      }

      if (a.tipo === "mensagem") {
        if (a.limparFalha) this.falha = null;
        if (a.fase) this.fase = a.fase;
        if (a.falhaHardware) this.falha = a.falhaHardware;
        if (typeof a.desvio === "number") this.desvioGiro = a.desvio;
        this.eletrico = calcularEstadoEletrico(this.telemetria, this.parametros, this.fase, this.falha);
        this._log(a.nivel, a.texto);
        this._emitEstado();
        return;
      }

      this._log("bruta", a.texto);
      this._emitEstado();
    }

    _registrarPonto() {
      this.rxTimes.push(performance.now() / 1000);
      this.totalRx += 1;
      this.historico.push({
        t: Date.now() / 1000,
        angulo: this.eletrico.angulo_deg,
        alvo: this.eletrico.alvo_efetivo_deg,
        comando_pid: this.eletrico.comando_pid,
        comando_motor: this.eletrico.comando_motor,
        termo_D: this.eletrico.termo_D,
      });
      if (this.historico.length > 260) this.historico.shift();
    }

    async definirModo(novoModo) {
      if (novoModo === this.modo) return { ok: true };
      this.modo = novoModo;
      this.historico = [];
      this.rxTimes = [];
      if (novoModo === "simulador") {
        await this.desconectarUsb(false);
        this.sim.parametros = { ...this.parametros };
        this.sim.reiniciar();
        this.fase = this.sim.fase;
        this.falha = null;
        this.desvioGiro = this.sim.desvioGiro;
        this.confirmados = new Set(Object.keys(PARAM_POR_NOME));
        this._log("info", "Simulador físico iniciado no navegador.");
        this._iniciarSimulador();
      } else {
        this._pararSimulador();
        this.fase = "desconectado";
        this.falha = null;
        this.desvioGiro = null;
        this.confirmados.clear();
        this._log("info", "Modo Hardware USB selecionado. Clique em 'Conectar USB' para escolher o Arduino.");
      }
      this._emitEstado();
      return { ok: true };
    }

    _iniciarSimulador() {
      this._pararSimulador();
      this.simTimer = window.setInterval(() => {
        const { telemetria, eletrico } = this.sim.avancar();
        this.fase = this.sim.fase;
        this.falha = this.sim.falhaHardware;
        this.telemetria = telemetria;
        this.eletrico = eletrico;
        if (!this.sim.telemetriaLigada) return;
        this._registrarPonto();
        this.onTelemetria({
          t: Date.now() / 1000,
          fase_firmware: this.fase,
          falha_hardware: this.falha,
          telemetria,
          eletrico,
          taxa_rx_hz: this._taxaRx(),
          total_pacotes_rx: this.totalRx,
          total_pacotes_tx: this.totalTx,
        });
      }, 50);
    }

    _pararSimulador() {
      if (this.simTimer) {
        window.clearInterval(this.simTimer);
        this.simTimer = null;
      }
    }

    async enviarComando(cmd) {
      const texto = String(cmd || "").trim();
      if (!texto) return { ok: false };

      if (this.modo === "simulador") {
        const partes = texto.split(/\s+/);
        const nome = partes[0].toLowerCase();
        if (nome === "marcar_equilibrio") {
          this.sim.parametros.angulo_equilibrio = Number(this.sim.angulo.toFixed(2));
          this._log("sucesso", `# ok angulo_equilibrio=${this.sim.angulo.toFixed(2)}`);
        } else if (nome === "telemetria") {
          this.sim.telemetriaLigada = !this.sim.telemetriaLigada;
          this.telemetriaLigada = this.sim.telemetriaLigada;
          this._log("info", `# ok telemetria=${this.telemetriaLigada ? "ligada" : "desligada"}`);
        } else if (PARAM_POR_NOME[nome] && partes.length >= 2) {
          const val = limitarParam(PARAM_POR_NOME[nome], Number(partes[1]));
          this.sim.parametros[nome] = val;
          this._log("info", `# ok ${nome}=${val.toFixed(PARAM_POR_NOME[nome].casas_decimais)}`);
        }
        this.parametros = { ...this.sim.parametros };
        this.totalTx += 1;
        this._emitEstado();
        return { ok: true };
      }

      if (!this.writer) {
        this._log("erro", "Arduino desconectado: clique em 'Conectar USB' primeiro.");
        this._emitEstado();
        return { ok: false };
      }
      this.filaCmd.push(texto);
      this._log("tx", `→ ${texto}`);
      this._emitEstado();
      this._despacharFila();
      return { ok: true };
    }

    async _despacharFila() {
      if (this.despachando || !this.writer) return;
      this.despachando = true;
      try {
        while (this.filaCmd.length && this.writer) {
          const cmd = this.filaCmd.shift();
          await this.writer.write(`${cmd}\n`);
          this.totalTx += 1;
          await new Promise((r) => window.setTimeout(r, 80));
        }
      } catch (err) {
        this._log("erro", `Falha ao enviar comando USB: ${err.message || err}`);
        this._emitEstado();
      } finally {
        this.despachando = false;
      }
    }

    async enviarParametro(nome, valor) {
      const def = PARAM_POR_NOME[nome];
      if (!def) return { ok: false };
      const lim = limitarParam(def, Number(valor));
      return this.enviarComando(`${nome} ${lim.toFixed(def.casas_decimais)}`);
    }

    acaoSimulador(acao, valor) {
      if (this.modo !== "simulador") return { ok: false };
      if (acao === "empurrar") {
        this.sim.anguloManual = null;
        this.sim.velAngular += Number(valor || 38);
      } else if (acao === "levantar") {
        this.sim.reiniciar(0.8);
      } else if (acao === "angulo_manual") {
        this.sim.anguloManual = valor === null ? null : Number(valor);
      } else if (acao === "falha") {
        this.sim.falhaHardware = valor || null;
        this.sim.fase = valor ? "erro" : "caido";
      }
      this._emitEstado();
      return { ok: true };
    }

    exportarCpp() {
      return gerarTrechoCpp(this.parametros);
    }
  }

  window.BrowserEngine = BrowserEngine;
})();
