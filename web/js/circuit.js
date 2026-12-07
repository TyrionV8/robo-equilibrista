/* global window, document */
/**
 * Diagrama interativo do circuito elétrico em tempo real (SVG + animação 60 FPS).
 * Suporta alternância instantânea entre Arduino Uno e Arduino Nano mantendo os
 * mesmos pinos lógicos do firmware robo_equilibrista.ino.
 */
(function initCircuitModule() {
  const SVG_NS = "http://www.w3.org/2000/svg";

  function el(tag, attrs = {}, text = null) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    if (text !== null) {
      node.textContent = text;
    }
    return node;
  }

  class CircuitView {
    constructor(container, onSelect) {
      this.container = container;
      this.onSelect = onSelect;
      this.boardType = "uno";
      this.selectedId = "circuito";
      this.state = null;

      // Estado de animação contínua a 60 FPS
      this.wheelPhase = 0;
      this.pulsePhase = 0;
      this.i2cPhase = 0;
      this.intPhase = 0;
      this.powerPhase = 0;
      this.smoothAngle = 0;
      this.lastFrameTs = performance.now();
      this.lastRxCount = 0;
      this.lastTxCount = 0;
      this.rxFlashUntil = 0;
      this.txFlashUntil = 0;

      this.refs = {};
      this.buildSvg();
    }

    setBoardType(type) {
      if (type !== "uno" && type !== "nano") return;
      if (this.boardType === type) return;
      this.boardType = type;
      this.buildSvg();
      if (this.state) {
        this.updateData(this.state);
      }
      this.emitInspector();
    }

    select(id) {
      this.selectedId = id;
      for (const [key, group] of Object.entries(this.refs.selectables || {})) {
        group.classList.toggle("svg-selected", key === id);
      }
      this.emitInspector();
    }

    updateData(snapshot) {
      this.state = snapshot;
      const now = performance.now();
      if ((snapshot.total_pacotes_rx || 0) !== this.lastRxCount) {
        this.lastRxCount = snapshot.total_pacotes_rx || 0;
        this.rxFlashUntil = now + 130;
      }
      if ((snapshot.total_pacotes_tx || 0) !== this.lastTxCount) {
        this.lastTxCount = snapshot.total_pacotes_tx || 0;
        this.txFlashUntil = now + 220;
      }
      this.applyStaticReadouts();
      this.emitInspector();
    }

    getBoardSpec() {
      if (this.boardType === "nano") {
        return {
          title: "ARDUINO NANO",
          sub: "ATmega328P · 16 MHz · 5 V",
          fill: "var(--pcb-nano)",
          x: 554, y: 274, w: 432, h: 148,
          pins: {
            d10: { x: 630, y: 288 },
            d9: { x: 658, y: 288 },
            d2: { x: 854, y: 288 },
            a4: { x: 770, y: 408 },
            a5: { x: 798, y: 408 },
            v5: { x: 882, y: 408 },
            gnd: { x: 938, y: 408 },
            vin: { x: 966, y: 408 },
          },
          routes: {
            in1: "M658 288 V96 H465",
            in2: "M630 288 V126 H465",
            int: "M656 548 V526 H494 V224 H624 A6 6 0 0 1 636 224 H652 A6 6 0 0 1 664 224 H854 V288",
            sda: "M770 408 V462 H800 V548",
            scl: "M798 408 V476 H836 V548",
            v5: "M882 408 V492 H908 V548",
            gndMain: "M938 408 V684 H365 V224",
            gndMpu: "M938 510 H872 V548",
            vinMain: "M966 408 V732 H305 V224",
            gndDot: { x: 938, y: 510 },
            i2cLabelPos: { x: 756, y: 478, anchor: "end" },
          },
        };
      }

      return {
        title: "ARDUINO UNO",
        sub: "ATmega328P · 16 MHz · 5 V",
        fill: "var(--pcb-uno)",
        x: 554, y: 248, w: 432, h: 198,
        pins: {
          d10: { x: 678, y: 262 },
          d9: { x: 702, y: 262 },
          d2: { x: 882, y: 262 },
          v5: { x: 654, y: 432 },
          gnd: { x: 682, y: 432 },
          vin: { x: 738, y: 432 },
          a4: { x: 890, y: 432 },
          a5: { x: 914, y: 432 },
        },
        routes: {
          in1: "M702 262 V96 H465",
          in2: "M678 262 V126 H465",
          int: "M656 548 V530 H588 A6 6 0 0 0 576 530 H556 A6 6 0 0 0 544 530 H494 V218 H672 A6 6 0 0 1 684 218 H696 A6 6 0 0 1 708 218 H882 V262",
          sda: "M890 432 V464 H800 V548",
          scl: "M914 432 V478 H836 V548",
          v5: "M654 432 V494 H908 V548",
          gndMain: "M682 432 V510 H582 V684 H365 V224",
          gndMpu: "M682 510 H872 V548",
          vinMain: "M738 432 V522 H550 V732 H305 V224",
          gndDot: { x: 682, y: 510 },
          i2cLabelPos: { x: 924, y: 468, anchor: "start" },
        },
      };
    }

    buildSvg() {
      this.container.innerHTML = "";
      this.refs = { selectables: {} };
      const spec = this.getBoardSpec();

      const svg = el("svg", {
        viewBox: "0 0 1040 764",
        role: "img",
        "aria-label": "Diagrama interativo em tempo real do circuito do robô equilibrista",
      });

      // Defs: grid + glow filters
      const defs = el("defs");
      const pat = el("pattern", { id: "bp-grid", width: 24, height: 24, patternUnits: "userSpaceOnUse" });
      pat.appendChild(el("path", { d: "M24 0H0V24", class: "svg-bg-grid", fill: "none" }));
      defs.appendChild(pat);

      const glow = el("filter", { id: "led-glow", x: "-60%", y: "-60%", width: "220%", height: "220%" });
      glow.appendChild(el("feGaussianBlur", { stdDeviation: "3.2", result: "blur" }));
      const merge = el("feMerge");
      merge.appendChild(el("feMergeNode", { in: "blur" }));
      merge.appendChild(el("feMergeNode", { in: "SourceGraphic" }));
      glow.appendChild(merge);
      defs.appendChild(glow);
      svg.appendChild(defs);

      // Fundo grade técnica
      svg.appendChild(el("rect", { x: 0, y: 0, width: 1040, height: 764, fill: "url(#bp-grid)" }));

      // ================================================================
      // CAMADA DE FIOS (BASE + PULSOS ANIMADOS)
      // ================================================================
      const wiresLayer = el("g", { id: "wires-layer" });
      const addWire = (id, d, colorVar, width = 3.2, pulseDash = "7 13") => {
        const g = el("g", { class: "svg-clickable", "data-id": id });
        const base = el("path", { d, class: "svg-wire", stroke: colorVar, "stroke-width": width });
        const pulse = el("path", {
          d,
          class: "svg-wire-pulse",
          stroke: "#ffffff",
          "stroke-width": width + 0.6,
          "stroke-dasharray": pulseDash,
          opacity: 0,
        });
        const hit = el("path", { d, class: "svg-wire-hit" });
        g.appendChild(base);
        g.appendChild(pulse);
        g.appendChild(hit);
        g.addEventListener("click", () => this.select(id));
        wiresLayer.appendChild(g);
        this.refs[`wire_${id}`] = { base, pulse, group: g };
        this.refs.selectables[id] = g;
      };

      // Alimentação 7,4 V e GND
      addWire("vin", spec.routes.vinMain, "var(--w-vin)", 3.4, "8 16");
      addWire("gnd", spec.routes.gndMain, "var(--w-gnd)", 3.0, "6 18");
      addWire("gnd_mpu", spec.routes.gndMpu, "var(--w-gnd)", 2.8, "6 18");
      wiresLayer.appendChild(el("circle", { cx: spec.routes.gndDot.x, cy: spec.routes.gndDot.y, r: 4.5, fill: "var(--w-gnd)" }));

      // Barramento 5 V e I²C (MPU6050 <-> Arduino)
      addWire("v5", spec.routes.v5, "var(--w-5v)", 3.0, "6 18");
      addWire("sda", spec.routes.sda, "var(--w-sda)", 3.0, "5 11");
      addWire("scl", spec.routes.scl, "var(--w-scl)", 3.0, "4 10");

      // Interrupção INT -> D2
      addWire("int", spec.routes.int, "var(--w-int)", 3.0, "6 26");

      // Sinais PWM D9 -> IN1 e D10 -> IN2
      addWire("in1", spec.routes.in1, "var(--w-in1)", 3.4, "8 12");
      addWire("in2", spec.routes.in2, "var(--w-in2)", 3.4, "8 12");

      // Fios do Motor (MOTOR-A)
      addWire("motor_a_top", "M250 134 H156", "var(--w-motor)", 3.6, "8 12");
      addWire("motor_a_bot", "M156 170 H250", "var(--w-motor)", 3.6, "8 12");

      svg.appendChild(wiresLayer);

      // Etiquetas dos fios com badges ao vivo (sem sobreposição em Uno nem em Nano)
      const labelsLayer = el("g", { id: "wire-badges" });
      labelsLayer.appendChild(el("text", { x: 476, y: 86, class: "svg-note" }, "D9 · frente"));
      labelsLayer.appendChild(el("text", { x: 476, y: 118, class: "svg-note" }, "D10 · ré"));
      labelsLayer.appendChild(el("text", { x: 504, y: 208, class: "svg-note" }, "INT → D2"));
      labelsLayer.appendChild(el("text", {
        x: spec.routes.i2cLabelPos.x,
        y: spec.routes.i2cLabelPos.y,
        "text-anchor": spec.routes.i2cLabelPos.anchor,
        class: "svg-note",
      }, "I²C 400 kHz"));
      labelsLayer.appendChild(el("text", { x: 378, y: 675, class: "svg-note" }, "GND comum (0 V)"));
      if (this.boardType === "nano") {
        labelsLayer.appendChild(el("text", { x: 632, y: 723, class: "svg-note" }, "Barramento 7,4 V (2S)"));
      }

      // Badges dinâmicos D9 / D10 / INT
      this.refs.badgeD9 = this._makeLiveBadge(labelsLayer, 568, 66, "D9: 0 (0%)");
      this.refs.badgeD10 = this._makeLiveBadge(labelsLayer, 496, 136, "D10: 0 (0%)");
      this.refs.badgeInt = this._makeLiveBadge(labelsLayer, 742, 192, "INT: 200 Hz");
      svg.appendChild(labelsLayer);

      // ================================================================
      // 1. MOTOR DC TT + 2 RODAS + CAPACITOR 100 nF
      // ================================================================
      const motorGroup = el("g", { class: "svg-clickable", "data-id": "motor" });
      motorGroup.addEventListener("click", () => this.select("motor"));
      this.refs.selectables.motor = motorGroup;

      // Eixo
      motorGroup.appendChild(el("line", { x1: 116, y1: 60, x2: 116, y2: 244, stroke: "var(--ink)", "stroke-width": 6, "stroke-linecap": "round" }));

      // Roda superior + clip para frisos animados
      motorGroup.appendChild(el("rect", { x: 68, y: 40, width: 96, height: 28, rx: 6, fill: "#1b221e", stroke: "var(--ink)", "stroke-width": 1.6, class: "board-outline" }));
      this.refs.wheelTopTreads = this._createWheelTreads(motorGroup, 72, 42, 88, 24);

      // Roda inferior
      motorGroup.appendChild(el("rect", { x: 68, y: 236, width: 96, height: 28, rx: 6, fill: "#1b221e", stroke: "var(--ink)", "stroke-width": 1.6, class: "board-outline" }));
      this.refs.wheelBotTreads = this._createWheelTreads(motorGroup, 72, 238, 88, 24);

      // Corpo do motor DC TT
      motorGroup.appendChild(el("circle", { cx: 116, cy: 152, r: 40, fill: "var(--metal)", stroke: "var(--ink)", "stroke-width": 2, class: "board-outline" }));
      motorGroup.appendChild(el("circle", { cx: 116, cy: 152, r: 30, fill: "#2b332f", stroke: "#5c6861", "stroke-width": 1.2 }));

      // Rotor giratório animado
      const rotor = el("g", { transform: "rotate(0 116 152)" });
      for (let i = 0; i < 6; i++) {
        const a = (i * 60 * Math.PI) / 180;
        rotor.appendChild(el("line", {
          x1: 116, y1: 152,
          x2: 116 + Math.cos(a) * 24,
          y2: 152 + Math.sin(a) * 24,
          stroke: "#d8ac4e",
          "stroke-width": 2.4,
          "stroke-linecap": "round",
        }));
      }
      rotor.appendChild(el("circle", { cx: 116, cy: 152, r: 8, fill: "#e4ece7", stroke: "#17201b", "stroke-width": 1.5 }));
      motorGroup.appendChild(rotor);
      this.refs.motorRotor = rotor;

      // Etiqueta de sentido e tensão do motor
      this.refs.motorStatusText = el("text", { x: 116, y: 284, "text-anchor": "middle", class: "svg-badge-text" }, "PARADO · 0.00 V");
      motorGroup.appendChild(this.refs.motorStatusText);
      motorGroup.appendChild(el("text", { x: 116, y: 300, "text-anchor": "middle", class: "svg-note" }, "Motor DC TT + 2 rodas"));

      // Capacitor cerâmico 100 nF entre terminais do motor
      const capMotor = el("g", { class: "svg-clickable", "data-id": "cap_motor" });
      capMotor.addEventListener("click", (ev) => {
        ev.stopPropagation();
        this.select("cap_motor");
      });
      capMotor.appendChild(el("line", { x1: 202, y1: 134, x2: 202, y2: 147, stroke: "var(--w-motor)", "stroke-width": 2 }));
      capMotor.appendChild(el("line", { x1: 202, y1: 157, x2: 202, y2: 170, stroke: "var(--w-motor)", "stroke-width": 2 }));
      capMotor.appendChild(el("line", { x1: 192, y1: 147, x2: 212, y2: 147, stroke: "#e8b92a", "stroke-width": 2.6 }));
      capMotor.appendChild(el("line", { x1: 192, y1: 157, x2: 212, y2: 157, stroke: "#e8b92a", "stroke-width": 2.6 }));
      capMotor.appendChild(el("circle", { cx: 202, cy: 134, r: 3.5, fill: "var(--w-motor)" }));
      capMotor.appendChild(el("circle", { cx: 202, cy: 170, r: 3.5, fill: "var(--w-motor)" }));
      capMotor.appendChild(el("text", { x: 202, y: 122, "text-anchor": "middle", class: "svg-note" }, "100 nF"));
      motorGroup.appendChild(capMotor);
      this.refs.selectables.cap_motor = capMotor;

      svg.appendChild(motorGroup);

      // ================================================================
      // 2. DRIVER PONTE H MX1508 (COM ESQUEMA INTERNO DE MOSFETs AO VIVO)
      // ================================================================
      const mxGroup = el("g", { class: "svg-clickable", "data-id": "mx1508" });
      mxGroup.addEventListener("click", () => this.select("mx1508"));
      this.refs.selectables.mx1508 = mxGroup;

      mxGroup.appendChild(el("rect", {
        x: 250, y: 58, width: 215, height: 166, rx: 7,
        fill: "var(--pcb-driver)", stroke: "#5c1714", "stroke-width": 1.6, class: "board-outline",
      }));
      mxGroup.appendChild(el("text", { x: 356, y: 80, "text-anchor": "middle", class: "svg-board-title", style: "font-size:15px" }, "MX1508 · PONTE H"));

      // Esquema interno ao vivo da Ponte H (Q1..Q4)
      const hb = el("g");
      hb.appendChild(el("rect", { x: 274, y: 88, width: 156, height: 102, rx: 5, fill: "rgba(12,16,14,0.52)", stroke: "rgba(243,240,228,0.22)" }));
      // Barramentos internos +7.4V e GND
      hb.appendChild(el("line", { x1: 292, y1: 100, x2: 412, y2: 100, stroke: "var(--w-vin)", "stroke-width": 1.6, opacity: 0.85 }));
      hb.appendChild(el("line", { x1: 292, y1: 176, x2: 412, y2: 176, stroke: "var(--w-gnd)", "stroke-width": 1.6, opacity: 0.85 }));
      // Ramos verticais
      hb.appendChild(el("line", { x1: 314, y1: 100, x2: 314, y2: 176, stroke: "rgba(243,240,228,0.28)", "stroke-width": 1.6 }));
      hb.appendChild(el("line", { x1: 390, y1: 100, x2: 390, y2: 176, stroke: "rgba(243,240,228,0.28)", "stroke-width": 1.6 }));
      // Ponte central (carga Motor-A)
      this.refs.hbCenterWire = el("line", { x1: 314, y1: 138, x2: 390, y2: 138, stroke: "var(--w-motor)", "stroke-width": 3, opacity: 0.4 });
      hb.appendChild(this.refs.hbCenterWire);
      this.refs.hbArrow = el("text", { x: 352, y: 133, "text-anchor": "middle", class: "svg-silk", style: "font-size:13px" }, "—");
      hb.appendChild(this.refs.hbArrow);

      // 4 transistores Q1..Q4
      this.refs.hbQ = {
        q1: this._makeMosfetNode(hb, 314, 117, "Q1"),
        q2: this._makeMosfetNode(hb, 390, 117, "Q2"),
        q3: this._makeMosfetNode(hb, 314, 159, "Q3"),
        q4: this._makeMosfetNode(hb, 390, 159, "Q4"),
      };
      this.refs.hbModeText = el("text", { x: 352, y: 187, "text-anchor": "middle", class: "svg-silk", style: "font-size:9px" }, "RODA LIVRE");
      hb.appendChild(this.refs.hbModeText);
      mxGroup.appendChild(hb);

      // Pads MX1508
      this._addPad(mxGroup, 250, 134, true);
      this._addPad(mxGroup, 250, 170, true);
      mxGroup.appendChild(el("text", { x: 258, y: 124, class: "svg-silk used", style: "font-size:8px" }, "A+"));
      mxGroup.appendChild(el("text", { x: 258, y: 184, class: "svg-silk used", style: "font-size:8px" }, "A−"));

      this._addPad(mxGroup, 465, 96, true);
      this._addPad(mxGroup, 465, 126, true);
      this._addPad(mxGroup, 465, 156, false);
      this._addPad(mxGroup, 465, 186, false);
      mxGroup.appendChild(el("text", { x: 455, y: 99, "text-anchor": "end", class: "svg-silk used" }, "IN1"));
      mxGroup.appendChild(el("text", { x: 455, y: 129, "text-anchor": "end", class: "svg-silk used" }, "IN2"));
      mxGroup.appendChild(el("text", { x: 455, y: 159, "text-anchor": "end", class: "svg-silk idle" }, "IN3"));
      mxGroup.appendChild(el("text", { x: 455, y: 189, "text-anchor": "end", class: "svg-silk idle" }, "IN4"));

      this._addPad(mxGroup, 305, 224, true);
      this._addPad(mxGroup, 365, 224, true);
      mxGroup.appendChild(el("text", { x: 305, y: 214, "text-anchor": "middle", class: "svg-silk used", style: "font-size:12px" }, "+"));
      mxGroup.appendChild(el("text", { x: 365, y: 214, "text-anchor": "middle", class: "svg-silk used", style: "font-size:12px" }, "−"));
      svg.appendChild(mxGroup);

      // Capacitor 100 µF no MX1508
      const capPow = el("g", { class: "svg-clickable", "data-id": "cap_power" });
      capPow.addEventListener("click", () => this.select("cap_power"));
      capPow.appendChild(el("path", { d: "M305 266 H328", stroke: "var(--w-vin)", "stroke-width": 2.6 }));
      capPow.appendChild(el("path", { d: "M342 266 H365", stroke: "var(--w-gnd)", "stroke-width": 2.6 }));
      capPow.appendChild(el("line", { x1: 329, y1: 254, x2: 329, y2: 278, stroke: "var(--ink)", "stroke-width": 2.6 }));
      capPow.appendChild(el("path", { d: "M340 254 Q334 266 340 278", fill: "none", stroke: "var(--ink)", "stroke-width": 2.6 }));
      capPow.appendChild(el("circle", { cx: 305, cy: 266, r: 4, fill: "var(--w-vin)" }));
      capPow.appendChild(el("circle", { cx: 365, cy: 266, r: 4, fill: "var(--w-gnd)" }));
      capPow.appendChild(el("text", { x: 335, y: 292, "text-anchor": "middle", class: "svg-note" }, "100 µF"));
      this.refs.capGlow = el("circle", { cx: 335, cy: 266, r: 17, fill: "none", stroke: "var(--w-vin)", "stroke-width": 1.6, opacity: 0 });
      capPow.appendChild(this.refs.capGlow);
      this.refs.selectables.cap_power = capPow;
      svg.appendChild(capPow);

      // ================================================================
      // 3. ARDUINO (UNO OU NANO)
      // ================================================================
      const boardGroup = el("g", { class: "svg-clickable", "data-id": "arduino" });
      boardGroup.addEventListener("click", () => this.select("arduino"));
      this.refs.selectables.arduino = boardGroup;
      this._renderArduinoBoard(boardGroup, spec);
      svg.appendChild(boardGroup);

      // ================================================================
      // 4. SENSOR MPU6050 (GY-521) COM HORIZONTE ARTIFICIAL AO VIVO
      // ================================================================
      const mpuGroup = el("g", { class: "svg-clickable", "data-id": "mpu6050" });
      mpuGroup.addEventListener("click", () => this.select("mpu6050"));
      this.refs.selectables.mpu6050 = mpuGroup;

      mpuGroup.appendChild(el("rect", {
        x: 632, y: 534, width: 320, height: 114, rx: 7,
        fill: "var(--pcb-mpu)", stroke: "#23215c", "stroke-width": 1.6, class: "board-outline",
      }));

      // Pinos do GY-521
      const mpuPins = [
        { x: 656, name: "INT", used: true },
        { x: 692, name: "AD0", used: false },
        { x: 728, name: "XCL", used: false },
        { x: 764, name: "XDA", used: false },
        { x: 800, name: "SDA", used: true },
        { x: 836, name: "SCL", used: true },
        { x: 872, name: "GND", used: true },
        { x: 908, name: "VCC", used: true },
      ];
      for (const p of mpuPins) {
        this._addPad(mpuGroup, p.x, 548, p.used);
        mpuGroup.appendChild(el("text", { x: p.x, y: 568, "text-anchor": "middle", class: `svg-silk ${p.used ? "used" : "idle"}` }, p.name));
      }

      // Mini horizonte artificial embutido no módulo MPU6050
      mpuGroup.appendChild(el("circle", { cx: 684, cy: 607, r: 27, fill: "#14182a", stroke: "rgba(243,240,228,0.35)", "stroke-width": 1.4 }));
      mpuGroup.appendChild(el("line", { x1: 684, y1: 582, x2: 684, y2: 632, stroke: "rgba(243,240,228,0.18)", "stroke-dasharray": "3 3" }));
      const horizon = el("g", { transform: "rotate(0 684 607)" });
      horizon.appendChild(el("line", { x1: 660, y1: 607, x2: 708, y2: 607, stroke: "#4dba7e", "stroke-width": 2.4, "stroke-linecap": "round" }));
      horizon.appendChild(el("line", { x1: 684, y1: 607, x2: 684, y2: 587, stroke: "#ec7db9", "stroke-width": 2, "stroke-linecap": "round" }));
      horizon.appendChild(el("circle", { cx: 684, cy: 607, r: 3, fill: "#f3f0e4" }));
      mpuGroup.appendChild(horizon);
      this.refs.mpuHorizon = horizon;

      mpuGroup.appendChild(el("text", { x: 726, y: 598, class: "svg-board-title", style: "font-size:16px" }, "MPU6050 · GY-521"));
      this.refs.mpuAngleText = el("text", { x: 726, y: 616, class: "svg-silk used", style: "font-size:11px;fill:#7ae3a7" }, "θ = +0.00°  ·  0x68");
      mpuGroup.appendChild(this.refs.mpuAngleText);
      this.refs.mpuMetaText = el("text", { x: 726, y: 632, class: "svg-silk idle", style: "font-size:9.5px" }, "DLPF 42 Hz · ±2 g · desvio —");
      mpuGroup.appendChild(this.refs.mpuMetaText);

      // LED verde de energia do módulo GY-521
      this.refs.mpuPwrLed = el("circle", { cx: 932, cy: 602, r: 4.2, fill: "#38c97a", filter: "url(#led-glow)" });
      mpuGroup.appendChild(this.refs.mpuPwrLed);
      mpuGroup.appendChild(el("text", { x: 932, y: 617, "text-anchor": "middle", class: "svg-silk idle", style: "font-size:7.5px" }, "PWR"));

      svg.appendChild(mpuGroup);

      // ================================================================
      // 5. BATERIA 2S (2 × 18650) + CHAVE GERAL
      // ================================================================
      const batGroup = el("g", { class: "svg-clickable", "data-id": "bateria" });
      batGroup.addEventListener("click", () => this.select("bateria"));
      this.refs.selectables.bateria = batGroup;

      // Conexão aos barramentos
      batGroup.appendChild(el("line", { x1: 454, y1: 684, x2: 454, y2: 696, stroke: "var(--w-gnd)", "stroke-width": 3 }));
      batGroup.appendChild(el("circle", { cx: 454, cy: 684, r: 4.2, fill: "var(--w-gnd)" }));
      batGroup.appendChild(el("line", { x1: 500, y1: 732, x2: 500, y2: 716, stroke: "var(--w-vin)", "stroke-width": 3 }));
      batGroup.appendChild(el("circle", { cx: 500, cy: 732, r: 4.2, fill: "var(--w-vin)" }));

      // Corpo da bateria 2S
      batGroup.appendChild(el("rect", { x: 396, y: 696, width: 112, height: 24, rx: 5, fill: "var(--sheet)", stroke: "var(--ink)", "stroke-width": 1.6, class: "board-outline" }));
      batGroup.appendChild(el("rect", { x: 401, y: 700, width: 46, height: 16, rx: 3, fill: "#285943" }));
      batGroup.appendChild(el("rect", { x: 453, y: 700, width: 46, height: 16, rx: 3, fill: "#285943" }));
      batGroup.appendChild(el("text", { x: 424, y: 712, "text-anchor": "middle", class: "svg-silk used", style: "font-size:8.5px" }, "3,7V"));
      batGroup.appendChild(el("text", { x: 476, y: 712, "text-anchor": "middle", class: "svg-silk used", style: "font-size:8.5px" }, "3,7V"));
      batGroup.appendChild(el("text", { x: 452, y: 751, "text-anchor": "middle", class: "svg-note" }, "Bateria 2S (2 × 18650 · 7,4 V) · chave ON"));

      svg.appendChild(batGroup);

      this.container.appendChild(svg);
      this.refs.svg = svg;
      this.select(this.selectedId);
    }

    _renderArduinoBoard(group, spec) {
      // Conector USB (USB-B para Uno, Mini-USB para Nano)
      if (this.boardType === "uno") {
        group.appendChild(el("rect", { x: 526, y: 274, width: 36, height: 52, rx: 3, fill: "var(--metal)", stroke: "var(--ink)", "stroke-width": 1.2 }));
        group.appendChild(el("text", { x: 542, y: 304, "text-anchor": "middle", class: "svg-silk used", style: "font-size:8.5px;fill:#17201b" }, "USB"));
        group.appendChild(el("rect", { x: 528, y: 382, width: 34, height: 42, rx: 3, fill: "#1f2422", stroke: "var(--ink)", "stroke-width": 1.2 }));
      } else {
        group.appendChild(el("rect", { x: 526, y: 322, width: 36, height: 52, rx: 3, fill: "var(--metal)", stroke: "var(--ink)", "stroke-width": 1.2 }));
        group.appendChild(el("text", { x: 542, y: 351, "text-anchor": "middle", class: "svg-silk used", style: "font-size:8.5px;fill:#17201b" }, "USB"));
      }

      // Placa PCB principal
      group.appendChild(el("rect", {
        x: spec.x, y: spec.y, width: spec.w, height: spec.h, rx: 7,
        fill: spec.fill, stroke: "#0b3648", "stroke-width": 1.6, class: "board-outline",
      }));

      // Microcontrolador ATmega328P estilizado
      if (this.boardType === "uno") {
        group.appendChild(el("rect", { x: 676, y: 332, width: 174, height: 44, rx: 3, fill: "#191d1b", stroke: "#48544e", "stroke-width": 1.2 }));
        group.appendChild(el("text", { x: 763, y: 358, "text-anchor": "middle", class: "svg-silk idle", style: "font-size:10px" }, "ATmega328P-PU · 16 MHz"));
        group.appendChild(el("text", { x: 763, y: 314, "text-anchor": "middle", class: "svg-board-title", style: "font-size:18px" }, spec.title));
      } else {
        group.appendChild(el("rect", {
          x: 724, y: 326, width: 42, height: 42, rx: 2,
          fill: "#191d1b", stroke: "#48544e", "stroke-width": 1.2,
          transform: "rotate(45 745 347)",
        }));
        group.appendChild(el("text", { x: 865, y: 344, "text-anchor": "middle", class: "svg-board-title", style: "font-size:17px" }, spec.title));
        group.appendChild(el("text", { x: 865, y: 362, "text-anchor": "middle", class: "svg-silk idle" }, "ATmega328P · 16 MHz"));
      }

      // LEDs da placa (ON, L/D13, TX, RX)
      const ledBaseX = 584;
      const ledBaseY = this.boardType === "uno" ? 334 : 332;
      const makeLed = (dx, dy, label, defaultFill) => {
        const c = el("circle", { cx: ledBaseX + dx, cy: ledBaseY + dy, r: 4.5, fill: defaultFill, stroke: "#101412", "stroke-width": 1 });
        group.appendChild(c);
        group.appendChild(el("text", { x: ledBaseX + dx + 9, y: ledBaseY + dy + 3, class: "svg-silk used", style: "font-size:8.5px" }, label));
        return c;
      };
      this.refs.ledOn = makeLed(0, 0, "ON", "#38c97a");
      this.refs.ledD13 = makeLed(0, 17, "L (D13)", "#3b423e");
      this.refs.ledTx = makeLed(0, 34, "TX", "#3b423e");
      this.refs.ledRx = makeLed(0, 51, "RX", "#3b423e");

      // Pinos da borda superior e inferior
      if (this.boardType === "uno") {
        const topPins = [
          [606, "D13", false], [630, "D12", false], [654, "~D11", false],
          [678, "~D10", true], [702, "~D9", true], [726, "D8", false],
          [762, "D7", false], [786, "~D6", false], [810, "~D5", false],
          [834, "D4", false], [858, "~D3", false], [882, "D2", true],
          [906, "TX1", false], [930, "RX0", false],
        ];
        for (const [x, name, used] of topPins) {
          this._addPad(group, x, 262, used);
          group.appendChild(el("text", { x, y: 282, "text-anchor": "middle", class: `svg-silk ${used ? "used" : "idle"}` }, name));
        }

        const botPins = [
          [626, "3V3", false], [654, "5V", true], [682, "GND", true],
          [710, "GND", false], [738, "VIN", true],
          [794, "A0", false], [818, "A1", false], [842, "A2", false],
          [866, "A3", false], [890, "A4", true], [914, "A5", true],
        ];
        for (const [x, name, used] of botPins) {
          this._addPad(group, x, 432, used);
          group.appendChild(el("text", { x, y: 418, "text-anchor": "middle", class: `svg-silk ${used ? "used" : "idle"}` }, name));
        }
      } else {
        const topPins = [
          [574, "D12", false], [602, "~D11", false], [630, "~D10", true], [658, "~D9", true],
          [686, "D8", false], [714, "D7", false], [742, "~D6", false], [770, "~D5", false],
          [798, "D4", false], [826, "~D3", false], [854, "D2", true], [882, "GND", false],
          [910, "RST", false], [938, "RX0", false], [966, "TX1", false],
        ];
        for (const [x, name, used] of topPins) {
          this._addPad(group, x, 288, used);
          group.appendChild(el("text", { x, y: 308, "text-anchor": "middle", class: `svg-silk ${used ? "used" : "idle"}` }, name));
        }

        const botPins = [
          [574, "D13", false], [602, "3V3", false], [630, "REF", false], [658, "A0", false],
          [686, "A1", false], [714, "A2", false], [742, "A3", false], [770, "A4", true],
          [798, "A5", true], [826, "A6", false], [854, "A7", false], [882, "5V", true],
          [910, "RST", false], [938, "GND", true], [966, "VIN", true],
        ];
        for (const [x, name, used] of botPins) {
          this._addPad(group, x, 408, used);
          group.appendChild(el("text", { x, y: 394, "text-anchor": "middle", class: `svg-silk ${used ? "used" : "idle"}` }, name));
        }
      }
    }

    _addPad(parent, cx, cy, used) {
      parent.appendChild(el("circle", {
        cx, cy, r: 4.8,
        fill: "var(--pad)",
        opacity: used ? 1 : 0.4,
      }));
      if (used) {
        parent.appendChild(el("circle", { cx, cy, r: 2.0, fill: "#161a18" }));
      }
    }

    _makeMosfetNode(parent, cx, cy, name) {
      const box = el("rect", {
        x: cx - 15, y: cy - 10, width: 30, height: 20, rx: 3,
        fill: "#262d29", stroke: "#5c6861", "stroke-width": 1.2,
      });
      const label = el("text", {
        x: cx, y: cy + 3.5, "text-anchor": "middle",
        class: "svg-silk", style: "font-size:8.5px",
      }, name);
      parent.appendChild(box);
      parent.appendChild(label);
      return { box, label };
    }

    _makeLiveBadge(parent, x, y, initialText) {
      const g = el("g");
      const bg = el("rect", { x, y, width: 102, height: 19, rx: 4, class: "svg-badge-bg" });
      const txt = el("text", { x: x + 51, y: y + 13, "text-anchor": "middle", class: "svg-badge-text" }, initialText);
      g.appendChild(bg);
      g.appendChild(txt);
      parent.appendChild(g);
      return { g, bg, txt };
    }

    _createWheelTreads(parent, x, y, w, h) {
      const treads = [];
      for (let i = 0; i < 6; i++) {
        const line = el("line", {
          x1: x + i * 16, y1: y + 3,
          x2: x + i * 16, y2: y + h - 3,
          stroke: "#617068", "stroke-width": 2.4, "stroke-linecap": "round",
        });
        parent.appendChild(line);
        treads.push(line);
      }
      return { x, w, treads };
    }

    applyStaticReadouts() {
      if (!this.state || !this.refs.badgeD9) return;
      const e = this.state.eletrico || {};
      const params = this.state.parametros || {};

      // Badges de PWM e interrupção
      this.refs.badgeD9.txt.textContent = `D9: ${e.pwm_in1 || 0} (${(e.duty_in1_pct || 0).toFixed(0)}%)`;
      this.refs.badgeD9.bg.style.stroke = (e.pwm_in1 || 0) > 0 ? "var(--w-in1)" : "var(--rule-strong)";

      this.refs.badgeD10.txt.textContent = `D10: ${e.pwm_in2 || 0} (${(e.duty_in2_pct || 0).toFixed(0)}%)`;
      this.refs.badgeD10.bg.style.stroke = (e.pwm_in2 || 0) > 0 ? "var(--w-in2)" : "var(--rule-strong)";

      this.refs.badgeInt.txt.textContent = `INT: ${e.taxa_int_hz || 200} Hz`;
      this.refs.badgeInt.bg.style.stroke = e.falha_hardware === "int" ? "#ff3b30" : "var(--w-int)";

      // Ponte H interna do MX1508
      const ph = e.ponte_h || {};
      const activeColor = ph.modo === "frente" ? "#a987ec" : "#43bbcf";
      for (const qKey of ["q1", "q2", "q3", "q4"]) {
        const active = Boolean(ph[qKey]);
        const node = this.refs.hbQ[qKey];
        node.box.setAttribute("fill", active ? activeColor : "#232a26");
        node.box.setAttribute("stroke", active ? "#ffffff" : "#56635b");
        node.label.setAttribute("fill", active ? "#111613" : "#d0d8d3");
      }

      if (ph.modo === "frente") {
        this.refs.hbModeText.textContent = `FRENTE · Q1+Q4 (${(e.duty_in1_pct || 0).toFixed(0)}%)`;
        this.refs.hbArrow.textContent = "→→";
        this.refs.hbArrow.setAttribute("fill", "#a987ec");
        this.refs.hbCenterWire.setAttribute("opacity", "1");
        this.refs.hbCenterWire.setAttribute("stroke", "#a987ec");
      } else if (ph.modo === "re") {
        this.refs.hbModeText.textContent = `RÉ · Q2+Q3 (${(e.duty_in2_pct || 0).toFixed(0)}%)`;
        this.refs.hbArrow.textContent = "←←";
        this.refs.hbArrow.setAttribute("fill", "#43bbcf");
        this.refs.hbCenterWire.setAttribute("opacity", "1");
        this.refs.hbCenterWire.setAttribute("stroke", "#43bbcf");
      } else {
        this.refs.hbModeText.textContent = "RODA LIVRE (0 V)";
        this.refs.hbArrow.textContent = "—";
        this.refs.hbArrow.setAttribute("fill", "#8c9a92");
        this.refs.hbCenterWire.setAttribute("opacity", "0.35");
        this.refs.hbCenterWire.setAttribute("stroke", "var(--w-motor)");
      }

      // Motor texto
      const sentidoLabel = e.sentido_motor === "frente" ? "FRENTE" : e.sentido_motor === "re" ? "RÉ" : "PARADO";
      const vm = typeof e.tensao_motor_v === "number" ? e.tensao_motor_v : 0;
      this.refs.motorStatusText.textContent = `${sentidoLabel} · ${vm >= 0 ? "+" : ""}${vm.toFixed(2)} V`;

      // MPU6050 leituras
      const ang = typeof e.angulo_deg === "number" ? e.angulo_deg : 0;
      this.refs.mpuAngleText.textContent = `θ = ${ang >= 0 ? "+" : ""}${ang.toFixed(2)}°  ·  0x68`;
      const desvio = this.state.desvio_giroscopio_dps;
      const desvioTxt = typeof desvio === "number" ? `${desvio.toFixed(3)} °/s` : "aguardando";
      const esc = Math.round(params.escala_acelerometro || 2);
      this.refs.mpuMetaText.textContent = `DLPF ${e.dlpf_giro_hz || 42} Hz · ±${esc} g · desvio ${desvioTxt}`;

      // Destaque de falha de hardware nos fios
      const falha = e.falha_hardware;
      this.refs.wire_int.base.classList.toggle("svg-wire-fault", falha === "int");
      this.refs.wire_sda.base.classList.toggle("svg-wire-fault", falha === "i2c");
      this.refs.wire_scl.base.classList.toggle("svg-wire-fault", falha === "i2c");
    }

    tick(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTs) / 1000));
      this.lastFrameTs = now;

      const s = this.state;
      const e = s ? s.eletrico || {} : {};
      const conectado = s && (s.modo === "simulador" || Boolean(s.porta_conectada));
      const falha = e.falha_hardware;

      // Suavização visual do horizonte do MPU6050
      const targetAngle = typeof e.angulo_deg === "number" ? e.angulo_deg : 0;
      this.smoothAngle += (targetAngle - this.smoothAngle) * Math.min(1, dt * 14);
      if (this.refs.mpuHorizon) {
        this.refs.mpuHorizon.setAttribute("transform", `rotate(${this.smoothAngle.toFixed(2)} 684 607)`);
      }

      // Rotação do motor e frisos das rodas proporcional ao PWM real
      const pwmIn1 = e.pwm_in1 || 0;
      const pwmIn2 = e.pwm_in2 || 0;
      const signedPwm = pwmIn1 - pwmIn2; // -255..+255
      const speedNorm = signedPwm / 255;

      if (Math.abs(speedNorm) > 0.01) {
        this.wheelPhase += speedNorm * dt * 420;
        if (this.refs.motorRotor) {
          this.refs.motorRotor.setAttribute("transform", `rotate(${(this.wheelPhase % 360).toFixed(1)} 116 152)`);
        }
        this._animateTreads(this.refs.wheelTopTreads, this.wheelPhase * 0.28);
        this._animateTreads(this.refs.wheelBotTreads, this.wheelPhase * 0.28);
      }

      // Animação dos fios PWM D9 (IN1) e D10 (IN2)
      this.pulsePhase += dt * (45 + Math.abs(speedNorm) * 140);
      this._animateWirePulse("in1", pwmIn1 > 0, (pwmIn1 / 255), this.pulsePhase);
      this._animateWirePulse("in2", pwmIn2 > 0, (pwmIn2 / 255), this.pulsePhase);

      // Fios do motor (inverte sentido conforme polaridade da ponte H)
      const motorAtivo = Math.abs(signedPwm) > 0;
      const dirMotor = signedPwm >= 0 ? -1 : 1;
      this._animateWirePulse("motor_a_top", motorAtivo, Math.abs(speedNorm), this.pulsePhase * dirMotor);
      this._animateWirePulse("motor_a_bot", motorAtivo, Math.abs(speedNorm), this.pulsePhase * dirMotor);

      // Interrupção INT -> D2 (MPU6050 -> Arduino)
      const intAtivo = conectado && falha !== "int";
      const taxaHz = e.taxa_int_hz || 200;
      this.intPhase += dt * (25 + (taxaHz / 200) * 65);
      this._animateWirePulse("int", intAtivo, 0.72, -this.intPhase);

      // Barramento I²C SDA/SCL
      const i2cAtivo = conectado && falha !== "i2c" && falha !== "int";
      this.i2cPhase += dt * 78;
      this._animateWirePulse("sda", i2cAtivo, 0.65, this.i2cPhase);
      this._animateWirePulse("scl", i2cAtivo, 0.55, -this.i2cPhase * 1.15);

      // Corrente na trilha de 7,4 V proporcional ao esforço do motor + capacitor 100 µF
      this.powerPhase += dt * (18 + Math.abs(speedNorm) * 95);
      this._animateWirePulse("vin", conectado && motorAtivo, 0.35 + Math.abs(speedNorm) * 0.65, this.powerPhase);
      if (this.refs.capGlow) {
        const capOp = motorAtivo ? (0.25 + 0.5 * Math.abs(speedNorm) * (0.65 + 0.35 * Math.sin(now * 0.018))) : 0;
        this.refs.capGlow.setAttribute("opacity", capOp.toFixed(2));
      }

      // LEDs do Arduino (ON, L/D13, TX, RX)
      if (this.refs.ledOn) {
        this.refs.ledOn.setAttribute("fill", conectado ? "#38c97a" : "#3a423e");
        this.refs.ledOn.setAttribute("filter", conectado ? "url(#led-glow)" : "");
      }
      if (this.refs.ledD13) {
        const estadoLed = e.led_d13 || "apagado";
        let fill = "#3a423e";
        let glowOn = false;
        if (estadoLed === "aceso") {
          fill = "#f2b84b";
          glowOn = true;
        } else if (estadoLed === "piscando") {
          const on = Math.floor(now / 260) % 2 === 0;
          fill = on ? "#f2b84b" : "#3a423e";
          glowOn = on;
        } else if (estadoLed === "erro") {
          const on = Math.floor(now / 110) % 2 === 0;
          fill = on ? "#ff3b30" : "#3a423e";
          glowOn = on;
        }
        this.refs.ledD13.setAttribute("fill", fill);
        this.refs.ledD13.setAttribute("filter", glowOn ? "url(#led-glow)" : "");
      }
      if (this.refs.ledRx) {
        const rxOn = now < this.rxFlashUntil;
        this.refs.ledRx.setAttribute("fill", rxOn ? "#43bbcf" : "#3a423e");
        this.refs.ledRx.setAttribute("filter", rxOn ? "url(#led-glow)" : "");
      }
      if (this.refs.ledTx) {
        const txOn = now < this.txFlashUntil;
        this.refs.ledTx.setAttribute("fill", txOn ? "#e8b92a" : "#3a423e");
        this.refs.ledTx.setAttribute("filter", txOn ? "url(#led-glow)" : "");
      }
      if (this.refs.mpuPwrLed) {
        const mpuOk = conectado && falha !== "i2c";
        this.refs.mpuPwrLed.setAttribute("fill", mpuOk ? "#38c97a" : falha === "i2c" ? "#ff3b30" : "#3a423e");
      }
    }

    _animateWirePulse(id, active, intensity, offset) {
      const ref = this.refs[`wire_${id}`];
      if (!ref) return;
      if (!active) {
        ref.pulse.setAttribute("opacity", "0");
        return;
      }
      const op = Math.max(0.28, Math.min(0.95, 0.3 + intensity * 0.65));
      ref.pulse.setAttribute("opacity", op.toFixed(2));
      ref.pulse.setAttribute("stroke-dashoffset", offset.toFixed(1));
    }

    _animateTreads(wheelRef, phase) {
      if (!wheelRef) return;
      const { x, w, treads } = wheelRef;
      const spacing = w / treads.length;
      for (let i = 0; i < treads.length; i++) {
        let pos = ((i * spacing + phase) % w + w) % w;
        const px = (x + pos).toFixed(1);
        treads[i].setAttribute("x1", px);
        treads[i].setAttribute("x2", px);
      }
    }

    emitInspector() {
      if (!this.onSelect) return;
      const s = this.state || {};
      const e = s.eletrico || {};
      const p = s.parametros || {};
      const placaNome = this.boardType === "uno" ? "Arduino Uno" : "Arduino Nano";

      const modoPonte = (e.ponte_h && e.ponte_h.modo) || "roda_livre";
      const modoPonteFmt = modoPonte === "re" ? "ré" : modoPonte === "roda_livre" ? "roda livre" : modoPonte;
      const sentidoFmt = e.sentido_motor === "re" ? "ré" : (e.sentido_motor || "parado");

      const infoMap = {
        circuito: {
          tag: "CIRCUITO",
          title: `Malha fechada (${placaNome} + MPU6050 + MX1508)`,
          body: "O MPU6050 avisa cada medição pelo pino INT (D2), o Arduino lê acelerômetro e giroscópio por I²C (A4/A5), calcula o PID e envia PWM pelos pinos D9/D10 à ponte H MX1508.",
          metrics: [
            `Amostragem: ${e.taxa_int_hz || 200} Hz`,
            `Ângulo θ: ${(e.angulo_deg || 0).toFixed(2)}°`,
            `Motor: ${sentidoFmt}`,
          ],
        },
        arduino: {
          tag: placaNome.toUpperCase(),
          title: `${placaNome} · Microcontrolador ATmega328P (16 MHz)`,
          body: "Executa o filtro complementar e o controlador proporcional-integral-derivativo (PID) a cada interrupção em D2. O LED interno L (D13) acende quando está equilibrando e pisca na calibração ou em falha.",
          metrics: [
            `LED D13: ${e.led_d13 || "apagado"}`,
            `USB: ${s.porta_conectada || (s.modo === "simulador" ? "simulador" : "desconectado")}`,
            `RX: ${s.taxa_rx_hz || 0} Hz`,
          ],
        },
        mpu6050: {
          tag: "IMU · MPU6050",
          title: "Sensor Inercial MPU6050 (módulo GY-521 · endereço I²C 0x68)",
          body: "Combina acelerômetro (±" + Math.round(p.escala_acelerometro || 2) + " g) e giroscópio (±500 °/s). O filtro digital interno (DLPF) atenua vibrações mecânicas antes de enviar os 14 bytes ao Arduino.",
          metrics: [
            `θ = ${(e.angulo_deg || 0).toFixed(2)}°`,
            `ω ≈ ${(e.velocidade_angular_dps || 0).toFixed(1)} °/s`,
            `DLPF: ${e.dlpf_giro_hz || 42} Hz (${e.dlpf_atraso_ms || 4.8} ms)`,
          ],
        },
        mx1508: {
          tag: "PONTE H · MX1508",
          title: "Driver Ponte H Dupla MX1508 (canal MOTOR-A ativo)",
          body: "Usa 4 transistores MOSFET em ponte H para inverter a polaridade e modular a tensão da bateria no motor conforme D9 (IN1) e D10 (IN2). Aceita no máximo 10 V.",
          metrics: [
            `Modo: ${modoPonteFmt}`,
            `IN1: ${e.pwm_in1 || 0}/255`,
            `IN2: ${e.pwm_in2 || 0}/255`,
          ],
        },
        motor: {
          tag: "ATUADOR · MOTOR",
          title: "Motor DC TT (redução 1:48) acoplado às duas rodas",
          body: "Recebe a saída da ponte H já corrigida pela zona morta (pwm_minimo). Quando o robô inclina para a frente (θ > alvo), gira para a frente para recolocar as rodas sob o centro de massa.",
          metrics: [
            `Sentido: ${sentidoFmt}`,
            `Tensão média est.: ${(e.tensao_motor_v || 0).toFixed(2)} V`,
            `PWM mínimo: ${Math.round(p.pwm_minimo || 40)}`,
          ],
        },
        cap_motor: {
          tag: "FILTRO EMI",
          title: "Capacitor cerâmico de 100 nF nos terminais do motor",
          body: "Atenua ruídos de alta frequência e interferência eletromagnética (EMI) gerados pelas escovas do motor DC, evitando travamentos no barramento I²C do MPU6050.",
          metrics: ["Valor: 100 nF (104)", "Ligação: paralelo a MOTOR-A"],
        },
        cap_power: {
          tag: "DESACOPLAMENTO",
          title: "Capacitor eletrolítico de 100 µF na alimentação do MX1508",
          body: "Fornece energia instantânea nos picos de partida e reversão rápida do motor, impedindo quedas de tensão que reiniciam o Arduino.",
          metrics: ["Valor: 100 µF", "Ligação: entre + e − do MX1508"],
        },
        bateria: {
          tag: "ALIMENTAÇÃO 2S",
          title: "Bateria Li-ion 2S (2 × 18650 em série · 7,4 V nominais)",
          body: "Alimenta o estágio de potência do MX1508 e o pino VIN do Arduino através da chave geral. Em carga plena atinge 8,4 V (dentro do limite de 10 V do MX1508).",
          metrics: ["Nominal: 7,4 V", "Carga máxima: 8,4 V", "Limite MX1508: 10 V"],
        },
        in1: {
          tag: "PWM · D9 → IN1",
          title: "Sinal de Modulação por Largura de Pulso (Timer 1) — Frente",
          body: "Ativa a diagonal Q1 + Q4 da ponte H para girar o motor para a frente. Com comando nulo ou ré, permanece em 0 V.",
          metrics: [
            `PWM: ${e.pwm_in1 || 0}/255`,
            `Ciclo ativo: ${(e.duty_in1_pct || 0).toFixed(1)}%`,
            `Tensão média pino: ${(e.tensao_d9_v || 0).toFixed(2)} V`,
          ],
        },
        in2: {
          tag: "PWM · D10 → IN2",
          title: "Sinal de Modulação por Largura de Pulso (Timer 1) — Ré",
          body: "Ativa a diagonal Q2 + Q3 da ponte H para girar o motor para trás (ré). Com comando nulo ou frente, permanece em 0 V.",
          metrics: [
            `PWM: ${e.pwm_in2 || 0}/255`,
            `Ciclo ativo: ${(e.duty_in2_pct || 0).toFixed(1)}%`,
            `Tensão média pino: ${(e.tensao_d10_v || 0).toFixed(2)} V`,
          ],
        },
        int: {
          tag: "INTERRUPÇÃO · D2",
          title: "Linha de interrupção externa INT0 (MPU6050 INT → Arduino D2)",
          body: "Pulso de 50 µs a cada nova amostra pronta no sensor. Garante que o PID rode em período constante sem depender de atrasos no loop().",
          metrics: [
            `Taxa: ${e.taxa_int_hz || 200} Hz`,
            `Período: ${e.periodo_amostragem_ms || 5} ms`,
            `Estado: ${e.falha_hardware === "int" ? "FALHA DE PULSO" : "normal"}`,
          ],
        },
        sda: {
          tag: "I²C · A4 → SDA",
          title: "Barramento I²C — Linha de Dados Bidirecional (SDA)",
          body: "Transmite os 14 bytes brutos de acelerômetro e giroscópio do MPU6050 para o Arduino a 400 kHz, além das configurações de registradores.",
          metrics: [
            "Clock I²C: 400 kHz",
            "Endereço: 0x68",
            `Estado: ${e.falha_hardware === "i2c" ? "FALHA I²C" : "ativo"}`,
          ],
        },
        scl: {
          tag: "I²C · A5 → SCL",
          title: "Barramento I²C — Linha de Relógio (SCL)",
          body: "Sincroniza cada bit transferido na linha SDA entre o Arduino (mestre) e o sensor MPU6050 (escravo) a 400 kHz.",
          metrics: [
            "Clock I²C: 400 kHz",
            `Estado: ${e.falha_hardware === "i2c" ? "FALHA I²C" : "ativo"}`,
          ],
        },
        v5: {
          tag: "REGULADO · 5 V",
          title: "Alimentação lógica 5 V (Arduino 5V → MPU6050 VCC)",
          body: "Alimenta o módulo GY-521, que possui regulador interno LDO de 3,3 V para o circuito integrado MPU6050.",
          metrics: ["Tensão: 5,0 V", "Regulador interno GY-521: 3,3 V"],
        },
        vin: {
          tag: "POTÊNCIA · 7,4 V",
          title: "Barramento positivo da bateria 2S (VIN + MX1508)",
          body: "Leva a energia da bateria após a chave geral para a ponte H e para o regulador VIN do Arduino.",
          metrics: ["Nominal: 7,4 V", `Carga motor: ${(e.pwm_ativo || 0)}/255`],
        },
        gnd: {
          tag: "REFERÊNCIA · GND",
          title: "Terra comum (0 V) entre bateria, MX1508, Arduino e MPU6050",
          body: "Sem referência de terra comum, os sinais PWM (D9/D10) e I²C (A4/A5) não possuem retorno elétrico válido.",
          metrics: ["Potencial: 0,00 V", "Obrigatório em todos os módulos"],
        },
        gnd_mpu: {
          tag: "REFERÊNCIA · GND",
          title: "Retorno de terra do módulo MPU6050",
          body: "Fecha a referência lógica de 0 V do barramento I²C e do sinal de interrupção INT.",
          metrics: ["Potencial: 0,00 V"],
        },
        motor_a_top: {
          tag: "SAÍDA · MOTOR-A",
          title: "Condutores de potência entre MX1508 e Motor DC TT",
          body: "A polaridade inverte dinamicamente conforme o comando PID. As setas animadas acompanham o sentido instantâneo da corrente.",
          metrics: [
            `Sentido: ${sentidoFmt}`,
            `Tensão média: ${(e.tensao_motor_v || 0).toFixed(2)} V`,
          ],
        },
        motor_a_bot: {
          tag: "SAÍDA · MOTOR-A",
          title: "Condutores de potência entre MX1508 e Motor DC TT",
          body: "A polaridade inverte dinamicamente conforme o comando PID. O capacitor de 100 nF em paralelo filtra ruídos das escovas.",
          metrics: [
            `Sentido: ${sentidoFmt}`,
            `Tensão média: ${(e.tensao_motor_v || 0).toFixed(2)} V`,
          ],
        },
      };

      this.onSelect(infoMap[this.selectedId] || infoMap.circuito);
    }
  }

  window.CircuitView = CircuitView;
})();
