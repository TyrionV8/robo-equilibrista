/* global window, document */
/**
 * Diagrama interativo do circuito elétrico em tempo real (SVG + animação 60 FPS).
 * Suporta alternância instantânea entre Arduino Uno / Arduino Nano e entre
 * 2 motores (MOTOR-A em D9/D10 + MOTOR-B em D3/D11) e 1 motor (MOTOR-A em D9/D10).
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
      this.motorCount = 2;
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
      if (this.state) this.updateData(this.state);
      this.emitInspector();
    }

    setMotorCount(count) {
      const normalized = count === 1 ? 1 : 2;
      if (this.motorCount === normalized) return;
      this.motorCount = normalized;
      if (normalized === 1 && ["motor_b", "in3", "in4", "motor_b_top", "motor_b_bot", "cap_motor_b"].includes(this.selectedId)) {
        this.selectedId = "circuito";
      }
      this.buildSvg();
      if (this.state) this.updateData(this.state);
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
      const two = this.motorCount === 2;
      // Deslocamento vertical para acomodar o Motor B acima do MX1508 com folga
      const dy = two ? 84 : 0;

      if (this.boardType === "nano") {
        const yTop = 288 + dy;
        const yBot = 408 + dy;
        const yInt = (two ? 304 : 224) + (two ? 0 : 0);
        const yMpuPin = 548 + dy;
        const yGndRail = 684 + dy;
        const yVinRail = 732 + dy;

        const in1Y = 96 + dy;
        const in2Y = 126 + dy;
        const in3Y = 156 + dy;
        const in4Y = 186 + dy;

        return {
          title: "ARDUINO NANO",
          sub: "ATmega328P · 16 MHz · 5 V",
          fill: "var(--pcb-nano)",
          x: 554, y: 274 + dy, w: 432, h: 148,
          dy,
          yMpuPin, yGndRail, yVinRail,
          routes: {
            in1: `M658 ${yTop} V${in1Y} H465`,
            in2: `M630 ${yTop} V${in2Y} H465`,
            in3: `M826 ${yTop} V${in3Y} H664 A6 6 0 0 0 652 ${in3Y} H636 A6 6 0 0 0 624 ${in3Y} H608 A6 6 0 0 0 596 ${in3Y} H465`,
            in4: `M602 ${yTop} V${in4Y} H465`,
            int: two
              ? `M656 ${yMpuPin} V${yMpuPin - 22} H494 V${yInt} H596 A6 6 0 0 1 608 ${yInt} H624 A6 6 0 0 1 636 ${yInt} H652 A6 6 0 0 1 664 ${yInt} H820 A6 6 0 0 1 832 ${yInt} H854 V${yTop}`
              : `M656 ${yMpuPin} V${yMpuPin - 22} H494 V${yInt} H624 A6 6 0 0 1 636 ${yInt} H652 A6 6 0 0 1 664 ${yInt} H854 V${yTop}`,
            sda: `M770 ${yBot} V${yBot + 54} H800 V${yMpuPin}`,
            scl: `M798 ${yBot} V${yBot + 68} H836 V${yMpuPin}`,
            v5: `M882 ${yBot} V${yBot + 84} H908 V${yMpuPin}`,
            gndMain: `M938 ${yBot} V${yGndRail} H365 V${224 + dy}`,
            gndMpu: `M938 ${yBot + 102} H872 V${yMpuPin}`,
            vinMain: `M966 ${yBot} V${yVinRail} H305 V${224 + dy}`,
            gndDot: { x: 938, y: yBot + 102 },
            i2cLabelPos: { x: 756, y: yBot + 70, anchor: "end" },
            yInt,
          },
        };
      }

      // ARDUINO UNO
      const yTop = 262 + dy;
      const yBot = 432 + dy;
      const yInt = two ? 302 : 218;
      const yMpuPin = 548 + dy;
      const yGndRail = 684 + dy;
      const yVinRail = 732 + dy;

      const in1Y = 96 + dy;
      const in2Y = 126 + dy;
      const in3Y = 156 + dy;
      const in4Y = 186 + dy;

      return {
        title: "ARDUINO UNO",
        sub: "ATmega328P · 16 MHz · 5 V",
        fill: "var(--pcb-uno)",
        x: 554, y: 248 + dy, w: 432, h: 198,
        dy,
        yMpuPin, yGndRail, yVinRail,
        routes: {
          in1: `M702 ${yTop} V${in1Y} H465`,
          in2: `M678 ${yTop} V${in2Y} H465`,
          in3: `M858 ${yTop} V${in3Y} H708 A6 6 0 0 0 696 ${in3Y} H684 A6 6 0 0 0 672 ${in3Y} H660 A6 6 0 0 0 648 ${in3Y} H465`,
          in4: `M654 ${yTop} V${in4Y} H465`,
          int: two
            ? `M656 ${yMpuPin} V${yMpuPin - 18} H588 A6 6 0 0 0 576 ${yMpuPin - 18} H556 A6 6 0 0 0 544 ${yMpuPin - 18} H494 V${yInt} H648 A6 6 0 0 1 660 ${yInt} H672 A6 6 0 0 1 684 ${yInt} H696 A6 6 0 0 1 708 ${yInt} H852 A6 6 0 0 1 864 ${yInt} H882 V${yTop}`
            : `M656 ${yMpuPin} V${yMpuPin - 18} H588 A6 6 0 0 0 576 ${yMpuPin - 18} H556 A6 6 0 0 0 544 ${yMpuPin - 18} H494 V${yInt} H672 A6 6 0 0 1 684 ${yInt} H696 A6 6 0 0 1 708 ${yInt} H882 V${yTop}`,
          sda: `M890 ${yBot} V${yBot + 32} H800 V${yMpuPin}`,
          scl: `M914 ${yBot} V${yBot + 46} H836 V${yMpuPin}`,
          v5: `M654 ${yBot} V${yBot + 62} H908 V${yMpuPin}`,
          gndMain: `M682 ${yBot} V${yBot + 78} H582 V${yGndRail} H365 V${224 + dy}`,
          gndMpu: `M682 ${yBot + 78} H872 V${yMpuPin}`,
          vinMain: `M738 ${yBot} V${yBot + 90} H550 V${yVinRail} H305 V${224 + dy}`,
          gndDot: { x: 682, y: yBot + 78 },
          i2cLabelPos: { x: 924, y: yBot + 36, anchor: "start" },
          yInt,
        },
      };
    }

    buildSvg() {
      this.container.innerHTML = "";
      this.refs = { selectables: {} };
      const spec = this.getBoardSpec();
      const two = this.motorCount === 2;
      const dy = spec.dy;
      const viewH = two ? 848 : 764;

      const svg = el("svg", {
        viewBox: `0 0 1040 ${viewH}`,
        role: "img",
        "aria-label": `Diagrama interativo em tempo real do circuito do robô equilibrista (${two ? "2 motores" : "1 motor"})`,
      });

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

      svg.appendChild(el("rect", { x: 0, y: 0, width: 1040, height: viewH, fill: "url(#bp-grid)" }));

      // ================================================================
      // CAMADA DE FIOS
      // ================================================================
      const wiresLayer = el("g", { id: "wires-layer" });
      const addWire = (id, d, colorVar, width = 3.2, pulseDash = "7 13", baseDash = null) => {
        const g = el("g", { class: "svg-clickable", "data-id": id });
        const baseAttrs = { d, class: "svg-wire", stroke: colorVar, "stroke-width": width };
        if (baseDash) baseAttrs["stroke-dasharray"] = baseDash;
        const base = el("path", baseAttrs);
        const pulse = el("path", {
          d,
          class: "svg-wire-pulse",
          stroke: "#ffffff",
          "stroke-width": width + 0.5,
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

      // Alimentação
      addWire("vin", spec.routes.vinMain, "var(--w-vin)", 3.4, "8 16");
      addWire("gnd", spec.routes.gndMain, "var(--w-gnd)", 3.0, "6 18");
      addWire("gnd_mpu", spec.routes.gndMpu, "var(--w-gnd)", 2.8, "6 18");
      wiresLayer.appendChild(el("circle", { cx: spec.routes.gndDot.x, cy: spec.routes.gndDot.y, r: 4.5, fill: "var(--w-gnd)" }));

      // 5 V e I²C
      addWire("v5", spec.routes.v5, "var(--w-5v)", 3.0, "6 18");
      addWire("sda", spec.routes.sda, "var(--w-sda)", 3.0, "5 11");
      addWire("scl", spec.routes.scl, "var(--w-scl)", 3.0, "4 10");

      // Interrupção INT -> D2
      addWire("int", spec.routes.int, "var(--w-int)", 3.0, "6 26");

      // Sinais PWM Motor A (D9 -> IN1, D10 -> IN2)
      addWire("in1", spec.routes.in1, "var(--w-in1)", 3.3, "8 12");
      addWire("in2", spec.routes.in2, "var(--w-in2)", 3.3, "8 12");

      // Sinais PWM Motor B (D3 -> IN3, D11 -> IN4) — tracejados como na folha de pinagem
      if (two) {
        addWire("in3", spec.routes.in3, "var(--w-in1)", 3.1, "8 12", "7 5");
        addWire("in4", spec.routes.in4, "var(--w-in2)", 3.1, "8 12", "7 5");
      }

      // Fios do Motor A (MOTOR-A)
      const motATopY = 134 + dy;
      const motABotY = 170 + dy;
      addWire("motor_a_top", `M250 ${motATopY} H152`, "var(--w-motor)", 3.5, "8 12");
      addWire("motor_a_bot", `M152 ${motABotY} H250`, "var(--w-motor)", 3.5, "8 12");

      // Fios do Motor B (MOTOR-B, saindo do topo do MX1508 para o Motor B)
      if (two) {
        addWire("motor_b_top", "M356 142 V74 H152", "var(--w-motor)", 3.3, "8 12", "7 5");
        addWire("motor_b_bot", "M152 104 H316 V142", "var(--w-motor)", 3.3, "8 12", "7 5");
      }

      svg.appendChild(wiresLayer);

      // ================================================================
      // ETIQUETAS DOS FIOS E BADGES AO VIVO (SEM SOBREPOSIÇÃO)
      // ================================================================
      const labelsLayer = el("g", { id: "wire-badges" });
      labelsLayer.appendChild(el("text", { x: 476, y: 86 + dy, class: "svg-note" }, two ? "D9 · frente A" : "D9 · frente"));
      labelsLayer.appendChild(el("text", { x: 476, y: 118 + dy, class: "svg-note" }, two ? "D10 · ré A" : "D10 · ré"));
      if (two) {
        labelsLayer.appendChild(el("text", { x: 718, y: 232, class: "svg-note" }, "D3 · frente B"));
        labelsLayer.appendChild(el("text", { x: 476, y: 263, class: "svg-note" }, "D11 · ré B"));
      }
      labelsLayer.appendChild(el("text", { x: 504, y: spec.routes.yInt - 8, class: "svg-note" }, "INT → D2"));
      labelsLayer.appendChild(el("text", {
        x: spec.routes.i2cLabelPos.x,
        y: spec.routes.i2cLabelPos.y,
        "text-anchor": spec.routes.i2cLabelPos.anchor,
        class: "svg-note",
      }, "I²C 400 kHz"));
      labelsLayer.appendChild(el("text", { x: 378, y: spec.yGndRail - 9, class: "svg-note" }, "GND comum (0 V)"));
      if (this.boardType === "nano") {
        labelsLayer.appendChild(el("text", { x: 632, y: spec.yVinRail - 9, class: "svg-note" }, "Barramento 7,4 V (2S)"));
      }

      // Painel compacto de badges ao vivo no quadrante superior direito (área livre de fios)
      if (two) {
        this.refs.badgeD9 = this._makeLiveBadge(labelsLayer, 734, 62, "IN1/IN3 (D9/D3): 0%", 226);
        this.refs.badgeD10 = this._makeLiveBadge(labelsLayer, 734, 90, "IN2/IN4 (D10/D11): 0%", 226);
        this.refs.badgeInt = this._makeLiveBadge(labelsLayer, 734, 118, "INT (D2): 200 Hz · 490 Hz PWM", 226);
      } else {
        this.refs.badgeD9 = this._makeLiveBadge(labelsLayer, 568, 66, "D9: 0 (0%)", 110);
        this.refs.badgeD10 = this._makeLiveBadge(labelsLayer, 496, 136, "D10: 0 (0%)", 110);
        this.refs.badgeInt = this._makeLiveBadge(labelsLayer, 742, 192, "INT: 200 Hz", 110);
      }
      svg.appendChild(labelsLayer);

      // ================================================================
      // 1. MOTORES E RODAS (2 MOTORES OU 1 MOTOR)
      // ================================================================
      if (two) {
        this._renderTwoMotors(svg, dy);
      } else {
        this._renderSingleMotor(svg);
      }

      // ================================================================
      // 2. DRIVER PONTE H DUPLA MX1508
      // ================================================================
      this._renderMx1508(svg, dy, two);

      // Capacitor 100 µF na alimentação do MX1508
      const capPowY = 266 + dy;
      const capPow = el("g", { class: "svg-clickable", "data-id": "cap_power" });
      capPow.addEventListener("click", () => this.select("cap_power"));
      capPow.appendChild(el("path", { d: `M305 ${capPowY} H328`, stroke: "var(--w-vin)", "stroke-width": 2.6 }));
      capPow.appendChild(el("path", { d: `M342 ${capPowY} H365`, stroke: "var(--w-gnd)", "stroke-width": 2.6 }));
      capPow.appendChild(el("line", { x1: 329, y1: capPowY - 12, x2: 329, y2: capPowY + 12, stroke: "var(--ink)", "stroke-width": 2.6 }));
      capPow.appendChild(el("path", { d: `M340 ${capPowY - 12} Q334 ${capPowY} 340 ${capPowY + 12}`, fill: "none", stroke: "var(--ink)", "stroke-width": 2.6 }));
      capPow.appendChild(el("circle", { cx: 305, cy: capPowY, r: 4, fill: "var(--w-vin)" }));
      capPow.appendChild(el("circle", { cx: 365, cy: capPowY, r: 4, fill: "var(--w-gnd)" }));
      capPow.appendChild(el("text", { x: 335, y: capPowY + 26, "text-anchor": "middle", class: "svg-note" }, "100 µF"));
      this.refs.capGlow = el("circle", { cx: 335, cy: capPowY, r: 17, fill: "none", stroke: "var(--w-vin)", "stroke-width": 1.6, opacity: 0 });
      capPow.appendChild(this.refs.capGlow);
      this.refs.selectables.cap_power = capPow;
      svg.appendChild(capPow);

      // ================================================================
      // 3. ARDUINO (UNO OU NANO)
      // ================================================================
      const boardGroup = el("g", { class: "svg-clickable", "data-id": "arduino" });
      boardGroup.addEventListener("click", () => this.select("arduino"));
      this.refs.selectables.arduino = boardGroup;
      this._renderArduinoBoard(boardGroup, spec, two);
      svg.appendChild(boardGroup);

      // ================================================================
      // 4. SENSOR MPU6050 (GY-521)
      // ================================================================
      this._renderMpu6050(svg, dy);

      // ================================================================
      // 5. BATERIA 2S + CHAVE GERAL
      // ================================================================
      const batGroup = el("g", { class: "svg-clickable", "data-id": "bateria" });
      batGroup.addEventListener("click", () => this.select("bateria"));
      this.refs.selectables.bateria = batGroup;

      const yBatTop = spec.yGndRail + 12;
      batGroup.appendChild(el("line", { x1: 454, y1: spec.yGndRail, x2: 454, y2: yBatTop, stroke: "var(--w-gnd)", "stroke-width": 3 }));
      batGroup.appendChild(el("circle", { cx: 454, cy: spec.yGndRail, r: 4.2, fill: "var(--w-gnd)" }));
      batGroup.appendChild(el("line", { x1: 500, y1: spec.yVinRail, x2: 500, y2: yBatTop + 20, stroke: "var(--w-vin)", "stroke-width": 3 }));
      batGroup.appendChild(el("circle", { cx: 500, cy: spec.yVinRail, r: 4.2, fill: "var(--w-vin)" }));

      batGroup.appendChild(el("rect", { x: 396, y: yBatTop, width: 112, height: 24, rx: 5, fill: "var(--sheet)", stroke: "var(--ink)", "stroke-width": 1.6, class: "board-outline" }));
      batGroup.appendChild(el("rect", { x: 401, y: yBatTop + 4, width: 46, height: 16, rx: 3, fill: "#285943" }));
      batGroup.appendChild(el("rect", { x: 453, y: yBatTop + 4, width: 46, height: 16, rx: 3, fill: "#285943" }));
      batGroup.appendChild(el("text", { x: 424, y: yBatTop + 16, "text-anchor": "middle", class: "svg-silk used", style: "font-size:8.5px" }, "3,7V"));
      batGroup.appendChild(el("text", { x: 476, y: yBatTop + 16, "text-anchor": "middle", class: "svg-silk used", style: "font-size:8.5px" }, "3,7V"));
      batGroup.appendChild(el("text", { x: 452, y: spec.yVinRail + 19, "text-anchor": "middle", class: "svg-note" }, "Bateria 2S (2 × 18650 · 7,4 V) · chave ON"));
      svg.appendChild(batGroup);

      this.container.appendChild(svg);
      this.refs.svg = svg;
      this.select(this.selectedId);
    }

    _renderSingleMotor(svg) {
      const motorGroup = el("g", { class: "svg-clickable", "data-id": "motor_a" });
      motorGroup.addEventListener("click", () => this.select("motor_a"));
      this.refs.selectables.motor_a = motorGroup;

      motorGroup.appendChild(el("line", { x1: 116, y1: 60, x2: 116, y2: 244, stroke: "var(--ink)", "stroke-width": 6, "stroke-linecap": "round" }));
      motorGroup.appendChild(el("rect", { x: 68, y: 40, width: 96, height: 28, rx: 6, fill: "#1b221e", stroke: "var(--ink)", "stroke-width": 1.6, class: "board-outline" }));
      this.refs.wheelTopTreads = this._createWheelTreads(motorGroup, 72, 42, 88, 24);
      motorGroup.appendChild(el("rect", { x: 68, y: 236, width: 96, height: 28, rx: 6, fill: "#1b221e", stroke: "var(--ink)", "stroke-width": 1.6, class: "board-outline" }));
      this.refs.wheelBotTreads = this._createWheelTreads(motorGroup, 72, 238, 88, 24);

      this.refs.motorRotorA = this._drawMotorBody(motorGroup, 116, 152, 38, "M");
      this.refs.motorRotorB = null;

      this.refs.motorStatusText = el("text", { x: 116, y: 284, "text-anchor": "middle", class: "svg-badge-text" }, "PARADO · 0.00 V");
      motorGroup.appendChild(this.refs.motorStatusText);
      motorGroup.appendChild(el("text", { x: 116, y: 300, "text-anchor": "middle", class: "svg-note" }, "Motor DC TT + 2 rodas"));

      this._drawCeramicCap(motorGroup, "cap_motor", 202, 134, 170, "100 nF");
      svg.appendChild(motorGroup);
    }

    _renderTwoMotors(svg, dy) {
      // MOTOR B (roda esquerda — topo)
      const motorB = el("g", { class: "svg-clickable", "data-id": "motor_b" });
      motorB.addEventListener("click", () => this.select("motor_b"));
      this.refs.selectables.motor_b = motorB;

      motorB.appendChild(el("line", { x1: 116, y1: 42, x2: 116, y2: 88, stroke: "var(--ink)", "stroke-width": 6, "stroke-linecap": "round" }));
      motorB.appendChild(el("rect", { x: 68, y: 18, width: 96, height: 26, rx: 6, fill: "#1b221e", stroke: "var(--ink)", "stroke-width": 1.6, class: "board-outline" }));
      this.refs.wheelTopTreads = this._createWheelTreads(motorB, 72, 20, 88, 22);
      this.refs.motorRotorB = this._drawMotorBody(motorB, 116, 89, 34, "B");
      motorB.appendChild(el("text", { x: 174, y: 35, class: "svg-badge-text" }, "Motor B · roda esquerda"));
      motorB.appendChild(el("text", { x: 174, y: 50, class: "svg-note" }, "canal MOTOR-B (D3 / D11)"));
      this._drawCeramicCap(motorB, "cap_motor_b", 204, 74, 104, "100 nF");
      svg.appendChild(motorB);

      // MOTOR A (roda direita — abaixo)
      const cyA = 152 + dy; // 236
      const motorA = el("g", { class: "svg-clickable", "data-id": "motor_a" });
      motorA.addEventListener("click", () => this.select("motor_a"));
      this.refs.selectables.motor_a = motorA;

      motorA.appendChild(el("line", { x1: 116, y1: cyA + 10, x2: 116, y2: cyA + 86, stroke: "var(--ink)", "stroke-width": 6, "stroke-linecap": "round" }));
      motorA.appendChild(el("rect", { x: 68, y: cyA + 74, width: 96, height: 26, rx: 6, fill: "#1b221e", stroke: "var(--ink)", "stroke-width": 1.6, class: "board-outline" }));
      this.refs.wheelBotTreads = this._createWheelTreads(motorA, 72, cyA + 76, 88, 22);
      this.refs.motorRotorA = this._drawMotorBody(motorA, 116, cyA, 34, "A");
      this._drawCeramicCap(motorA, "cap_motor", 204, 134 + dy, 170 + dy, "100 nF");

      this.refs.motorStatusText = el("text", { x: 116, y: cyA + 120, "text-anchor": "middle", class: "svg-badge-text" }, "PARADO · 0.00 V");
      motorA.appendChild(this.refs.motorStatusText);
      motorA.appendChild(el("text", { x: 116, y: cyA + 136, "text-anchor": "middle", class: "svg-note" }, "Motor A · roda direita (D9/D10)"));
      svg.appendChild(motorA);
    }

    _drawMotorBody(parent, cx, cy, r, letter) {
      parent.appendChild(el("circle", { cx, cy, r, fill: "var(--metal)", stroke: "var(--ink)", "stroke-width": 2, class: "board-outline" }));
      parent.appendChild(el("circle", { cx, cy, r: r - 9, fill: "#2b332f", stroke: "#5c6861", "stroke-width": 1.2 }));
      const rotor = el("g", { transform: `rotate(0 ${cx} ${cy})` });
      for (let i = 0; i < 6; i++) {
        const a = (i * 60 * Math.PI) / 180;
        rotor.appendChild(el("line", {
          x1: cx, y1: cy,
          x2: cx + Math.cos(a) * (r - 13),
          y2: cy + Math.sin(a) * (r - 13),
          stroke: "#d8ac4e",
          "stroke-width": 2.3,
          "stroke-linecap": "round",
        }));
      }
      parent.appendChild(rotor);
      parent.appendChild(el("circle", { cx, cy, r: 10, fill: "#e4ece7", stroke: "#17201b", "stroke-width": 1.5 }));
      parent.appendChild(el("text", { x: cx, y: cy + 4, "text-anchor": "middle", class: "svg-badge-text", style: "font-size:11px;fill:#17201b" }, letter));
      return { group: rotor, cx, cy };
    }

    _drawCeramicCap(parent, id, x, yTop, yBot, label) {
      const mid = (yTop + yBot) / 2;
      const g = el("g", { class: "svg-clickable", "data-id": id });
      g.addEventListener("click", (ev) => {
        ev.stopPropagation();
        this.select(id);
      });
      g.appendChild(el("line", { x1: x, y1: yTop, x2: x, y2: mid - 4, stroke: "var(--w-motor)", "stroke-width": 2 }));
      g.appendChild(el("line", { x1: x, y1: mid + 4, x2: x, y2: yBot, stroke: "var(--w-motor)", "stroke-width": 2 }));
      g.appendChild(el("line", { x1: x - 9, y1: mid - 4, x2: x + 9, y2: mid - 4, stroke: "#e8b92a", "stroke-width": 2.4 }));
      g.appendChild(el("line", { x1: x - 9, y1: mid + 4, x2: x + 9, y2: mid + 4, stroke: "#e8b92a", "stroke-width": 2.4 }));
      g.appendChild(el("circle", { cx: x, cy: yTop, r: 3.3, fill: "var(--w-motor)" }));
      g.appendChild(el("circle", { cx: x, cy: yBot, r: 3.3, fill: "var(--w-motor)" }));
      g.appendChild(el("text", { x, y: yTop - 7, "text-anchor": "middle", class: "svg-note", style: "font-size:9.5px" }, label));
      parent.appendChild(g);
      this.refs.selectables[id] = g;
    }

    _renderMx1508(svg, dy, two) {
      const mxGroup = el("g", { class: "svg-clickable", "data-id": "mx1508" });
      mxGroup.addEventListener("click", () => this.select("mx1508"));
      this.refs.selectables.mx1508 = mxGroup;

      const y0 = 58 + dy;
      mxGroup.appendChild(el("rect", {
        x: 250, y: y0, width: 215, height: 166, rx: 7,
        fill: "var(--pcb-driver)", stroke: "#5c1714", "stroke-width": 1.6, class: "board-outline",
      }));
      mxGroup.appendChild(el("text", { x: 354, y: y0 + 22, "text-anchor": "middle", class: "svg-board-title", style: "font-size:13px" }, "MX1508 · PONTE H DUPLA"));

      // Pads MOTOR-B (topo)
      this._addPad(mxGroup, 316, y0, two);
      this._addPad(mxGroup, 356, y0, two);
      if (two) {
        mxGroup.appendChild(el("text", { x: 304, y: y0 - 6, "text-anchor": "end", class: "svg-note", style: "font-size:9px" }, "B−"));
        mxGroup.appendChild(el("text", { x: 368, y: y0 - 6, class: "svg-note", style: "font-size:9px" }, "B+"));
      }

      // Esquema interno ao vivo (2 pontes H lado a lado em modo 2 motores, ou 1 ponte em 1 motor)
      const hb = el("g");
      hb.appendChild(el("rect", { x: 270, y: y0 + 28, width: 162, height: 106, rx: 5, fill: "rgba(12,16,14,0.55)", stroke: "rgba(243,240,228,0.22)" }));
      this.refs.hbQ = {};

      if (two) {
        // Ponte A (esquerda) + Ponte B (direita)
        const drawMiniBridge = (ox, prefix, qNames) => {
          hb.appendChild(el("text", { x: ox + 36, y: y0 + 40, "text-anchor": "middle", class: "svg-silk idle", style: "font-size:8px" }, prefix));
          hb.appendChild(el("line", { x1: ox + 10, y1: y0 + 45, x2: ox + 62, y2: y0 + 45, stroke: "var(--w-vin)", "stroke-width": 1.4, opacity: 0.85 }));
          hb.appendChild(el("line", { x1: ox + 10, y1: y0 + 112, x2: ox + 62, y2: y0 + 112, stroke: "var(--w-gnd)", "stroke-width": 1.4, opacity: 0.85 }));
          hb.appendChild(el("line", { x1: ox + 18, y1: y0 + 45, x2: ox + 18, y2: y0 + 112, stroke: "rgba(243,240,228,0.25)", "stroke-width": 1.4 }));
          hb.appendChild(el("line", { x1: ox + 54, y1: y0 + 45, x2: ox + 54, y2: y0 + 112, stroke: "rgba(243,240,228,0.25)", "stroke-width": 1.4 }));
          const center = el("line", { x1: ox + 18, y1: y0 + 78, x2: ox + 54, y2: y0 + 78, stroke: "var(--w-motor)", "stroke-width": 2.5, opacity: 0.4 });
          hb.appendChild(center);
          this.refs.hbQ[qNames[0]] = this._makeMosfetNode(hb, ox + 18, y0 + 60, qNames[0].toUpperCase(), 24, 16);
          this.refs.hbQ[qNames[1]] = this._makeMosfetNode(hb, ox + 54, y0 + 60, qNames[1].toUpperCase(), 24, 16);
          this.refs.hbQ[qNames[2]] = this._makeMosfetNode(hb, ox + 18, y0 + 96, qNames[2].toUpperCase(), 24, 16);
          this.refs.hbQ[qNames[3]] = this._makeMosfetNode(hb, ox + 54, y0 + 96, qNames[3].toUpperCase(), 24, 16);
          return center;
        };
        this.refs.hbCenterWireA = drawMiniBridge(276, "CANAL A", ["q1", "q2", "q3", "q4"]);
        hb.appendChild(el("line", { x1: 351, y1: y0 + 34, x2: 351, y2: y0 + 118, stroke: "rgba(243,240,228,0.16)", "stroke-dasharray": "2 3" }));
        this.refs.hbCenterWireB = drawMiniBridge(355, "CANAL B", ["q5", "q6", "q7", "q8"]);
        this.refs.hbArrow = null;
      } else {
        hb.appendChild(el("line", { x1: 292, y1: y0 + 42, x2: 412, y2: y0 + 42, stroke: "var(--w-vin)", "stroke-width": 1.6, opacity: 0.85 }));
        hb.appendChild(el("line", { x1: 292, y1: y0 + 116, x2: 412, y2: y0 + 116, stroke: "var(--w-gnd)", "stroke-width": 1.6, opacity: 0.85 }));
        hb.appendChild(el("line", { x1: 314, y1: y0 + 42, x2: 314, y2: y0 + 116, stroke: "rgba(243,240,228,0.28)", "stroke-width": 1.6 }));
        hb.appendChild(el("line", { x1: 390, y1: y0 + 42, x2: 390, y2: y0 + 116, stroke: "rgba(243,240,228,0.28)", "stroke-width": 1.6 }));
        this.refs.hbCenterWireA = el("line", { x1: 314, y1: y0 + 79, x2: 390, y2: y0 + 79, stroke: "var(--w-motor)", "stroke-width": 3, opacity: 0.4 });
        this.refs.hbCenterWireB = null;
        hb.appendChild(this.refs.hbCenterWireA);
        this.refs.hbArrow = el("text", { x: 352, y: y0 + 74, "text-anchor": "middle", class: "svg-silk", style: "font-size:13px" }, "—");
        hb.appendChild(this.refs.hbArrow);
        this.refs.hbQ.q1 = this._makeMosfetNode(hb, 314, y0 + 59, "Q1", 30, 20);
        this.refs.hbQ.q2 = this._makeMosfetNode(hb, 390, y0 + 59, "Q2", 30, 20);
        this.refs.hbQ.q3 = this._makeMosfetNode(hb, 314, y0 + 99, "Q3", 30, 20);
        this.refs.hbQ.q4 = this._makeMosfetNode(hb, 390, y0 + 99, "Q4", 30, 20);
      }

      this.refs.hbModeText = el("text", { x: 351, y: y0 + 128, "text-anchor": "middle", class: "svg-silk", style: "font-size:8.8px" }, "RODA LIVRE (0 V)");
      hb.appendChild(this.refs.hbModeText);
      mxGroup.appendChild(hb);

      // Pads MOTOR-A (esquerda)
      this._addPad(mxGroup, 250, 134 + dy, true);
      this._addPad(mxGroup, 250, 170 + dy, true);
      mxGroup.appendChild(el("text", { x: 257, y: 124 + dy, class: "svg-silk used", style: "font-size:7.8px" }, "A+"));
      mxGroup.appendChild(el("text", { x: 257, y: 184 + dy, class: "svg-silk used", style: "font-size:7.8px" }, "A−"));

      // Pads IN1..IN4 (direita)
      this._addPad(mxGroup, 465, 96 + dy, true);
      this._addPad(mxGroup, 465, 126 + dy, true);
      this._addPad(mxGroup, 465, 156 + dy, two);
      this._addPad(mxGroup, 465, 186 + dy, two);
      mxGroup.appendChild(el("text", { x: 455, y: 99 + dy, "text-anchor": "end", class: "svg-silk used" }, "IN1"));
      mxGroup.appendChild(el("text", { x: 455, y: 129 + dy, "text-anchor": "end", class: "svg-silk used" }, "IN2"));
      mxGroup.appendChild(el("text", { x: 455, y: 159 + dy, "text-anchor": "end", class: `svg-silk ${two ? "used" : "idle"}` }, "IN3"));
      mxGroup.appendChild(el("text", { x: 455, y: 189 + dy, "text-anchor": "end", class: `svg-silk ${two ? "used" : "idle"}` }, "IN4"));

      // Pads energia (base)
      this._addPad(mxGroup, 305, 224 + dy, true);
      this._addPad(mxGroup, 365, 224 + dy, true);
      mxGroup.appendChild(el("text", { x: 305, y: 214 + dy, "text-anchor": "middle", class: "svg-silk used", style: "font-size:12px" }, "+"));
      mxGroup.appendChild(el("text", { x: 365, y: 214 + dy, "text-anchor": "middle", class: "svg-silk used", style: "font-size:12px" }, "−"));
      svg.appendChild(mxGroup);
    }

    _renderMpu6050(svg, dy) {
      const y0 = 534 + dy;
      const yPin = 548 + dy;
      const cyH = 607 + dy;
      const mpuGroup = el("g", { class: "svg-clickable", "data-id": "mpu6050" });
      mpuGroup.addEventListener("click", () => this.select("mpu6050"));
      this.refs.selectables.mpu6050 = mpuGroup;

      mpuGroup.appendChild(el("rect", {
        x: 632, y: y0, width: 320, height: 114, rx: 7,
        fill: "var(--pcb-mpu)", stroke: "#23215c", "stroke-width": 1.6, class: "board-outline",
      }));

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
        this._addPad(mpuGroup, p.x, yPin, p.used);
        mpuGroup.appendChild(el("text", { x: p.x, y: yPin + 20, "text-anchor": "middle", class: `svg-silk ${p.used ? "used" : "idle"}` }, p.name));
      }

      mpuGroup.appendChild(el("circle", { cx: 684, cy: cyH, r: 27, fill: "#14182a", stroke: "rgba(243,240,228,0.35)", "stroke-width": 1.4 }));
      mpuGroup.appendChild(el("line", { x1: 684, y1: cyH - 25, x2: 684, y2: cyH + 25, stroke: "rgba(243,240,228,0.18)", "stroke-dasharray": "3 3" }));
      const horizon = el("g", { transform: `rotate(0 684 ${cyH})` });
      horizon.appendChild(el("line", { x1: 660, y1: cyH, x2: 708, y2: cyH, stroke: "#4dba7e", "stroke-width": 2.4, "stroke-linecap": "round" }));
      horizon.appendChild(el("line", { x1: 684, y1: cyH, x2: 684, y2: cyH - 20, stroke: "#ec7db9", "stroke-width": 2, "stroke-linecap": "round" }));
      horizon.appendChild(el("circle", { cx: 684, cy: cyH, r: 3, fill: "#f3f0e4" }));
      mpuGroup.appendChild(horizon);
      this.refs.mpuHorizon = { group: horizon, cy: cyH };

      mpuGroup.appendChild(el("text", { x: 726, y: cyH - 9, class: "svg-board-title", style: "font-size:16px" }, "MPU6050 · GY-521"));
      this.refs.mpuAngleText = el("text", { x: 726, y: cyH + 9, class: "svg-silk used", style: "font-size:11px;fill:#7ae3a7" }, "θ = +0.00°  ·  0x68");
      mpuGroup.appendChild(this.refs.mpuAngleText);
      this.refs.mpuMetaText = el("text", { x: 726, y: cyH + 25, class: "svg-silk idle", style: "font-size:9.5px" }, "DLPF 42 Hz · ±2 g · desvio —");
      mpuGroup.appendChild(this.refs.mpuMetaText);

      this.refs.mpuPwrLed = el("circle", { cx: 932, cy: cyH - 5, r: 4.2, fill: "#38c97a", filter: "url(#led-glow)" });
      mpuGroup.appendChild(this.refs.mpuPwrLed);
      mpuGroup.appendChild(el("text", { x: 932, y: cyH + 10, "text-anchor": "middle", class: "svg-silk idle", style: "font-size:7.5px" }, "PWR"));

      svg.appendChild(mpuGroup);
    }

    _renderArduinoBoard(group, spec, two) {
      const dy = spec.dy;
      if (this.boardType === "uno") {
        group.appendChild(el("rect", { x: 526, y: 274 + dy, width: 36, height: 52, rx: 3, fill: "var(--metal)", stroke: "var(--ink)", "stroke-width": 1.2 }));
        group.appendChild(el("text", { x: 542, y: 304 + dy, "text-anchor": "middle", class: "svg-silk used", style: "font-size:8.5px;fill:#17201b" }, "USB"));
        group.appendChild(el("rect", { x: 528, y: 382 + dy, width: 34, height: 42, rx: 3, fill: "#1f2422", stroke: "var(--ink)", "stroke-width": 1.2 }));
      } else {
        group.appendChild(el("rect", { x: 526, y: 322 + dy, width: 36, height: 52, rx: 3, fill: "var(--metal)", stroke: "var(--ink)", "stroke-width": 1.2 }));
        group.appendChild(el("text", { x: 542, y: 351 + dy, "text-anchor": "middle", class: "svg-silk used", style: "font-size:8.5px;fill:#17201b" }, "USB"));
      }

      group.appendChild(el("rect", {
        x: spec.x, y: spec.y, width: spec.w, height: spec.h, rx: 7,
        fill: spec.fill, stroke: "#0b3648", "stroke-width": 1.6, class: "board-outline",
      }));

      if (this.boardType === "uno") {
        group.appendChild(el("rect", { x: 676, y: 332 + dy, width: 174, height: 44, rx: 3, fill: "#191d1b", stroke: "#48544e", "stroke-width": 1.2 }));
        group.appendChild(el("text", { x: 763, y: 358 + dy, "text-anchor": "middle", class: "svg-silk idle", style: "font-size:10px" }, "ATmega328P-PU · 16 MHz"));
        group.appendChild(el("text", { x: 763, y: 314 + dy, "text-anchor": "middle", class: "svg-board-title", style: "font-size:18px" }, spec.title));
      } else {
        group.appendChild(el("rect", {
          x: 724, y: 326 + dy, width: 42, height: 42, rx: 2,
          fill: "#191d1b", stroke: "#48544e", "stroke-width": 1.2,
          transform: `rotate(45 745 ${347 + dy})`,
        }));
        group.appendChild(el("text", { x: 865, y: 344 + dy, "text-anchor": "middle", class: "svg-board-title", style: "font-size:17px" }, spec.title));
        group.appendChild(el("text", { x: 865, y: 362 + dy, "text-anchor": "middle", class: "svg-silk idle" }, "ATmega328P · 16 MHz"));
      }

      const ledBaseX = 584;
      const ledBaseY = (this.boardType === "uno" ? 334 : 332) + dy;
      const makeLed = (dx, ldy, label, defaultFill) => {
        const c = el("circle", { cx: ledBaseX + dx, cy: ledBaseY + ldy, r: 4.5, fill: defaultFill, stroke: "#101412", "stroke-width": 1 });
        group.appendChild(c);
        group.appendChild(el("text", { x: ledBaseX + dx + 9, y: ledBaseY + ldy + 3, class: "svg-silk used", style: "font-size:8.5px" }, label));
        return c;
      };
      this.refs.ledOn = makeLed(0, 0, "ON", "#38c97a");
      this.refs.ledD13 = makeLed(0, 17, "L (D13)", "#3b423e");
      this.refs.ledTx = makeLed(0, 34, "TX", "#3b423e");
      this.refs.ledRx = makeLed(0, 51, "RX", "#3b423e");

      if (this.boardType === "uno") {
        const topPins = [
          [606, "D13", false], [630, "D12", false], [654, "~D11", two],
          [678, "~D10", true], [702, "~D9", true], [726, "D8", false],
          [762, "D7", false], [786, "~D6", false], [810, "~D5", false],
          [834, "D4", false], [858, "~D3", two], [882, "D2", true],
          [906, "TX1", false], [930, "RX0", false],
        ];
        for (const [x, name, used] of topPins) {
          this._addPad(group, x, 262 + dy, used);
          group.appendChild(el("text", { x, y: 282 + dy, "text-anchor": "middle", class: `svg-silk ${used ? "used" : "idle"}` }, name));
        }

        const botPins = [
          [626, "3V3", false], [654, "5V", true], [682, "GND", true],
          [710, "GND", false], [738, "VIN", true],
          [794, "A0", false], [818, "A1", false], [842, "A2", false],
          [866, "A3", false], [890, "A4", true], [914, "A5", true],
        ];
        for (const [x, name, used] of botPins) {
          this._addPad(group, x, 432 + dy, used);
          group.appendChild(el("text", { x, y: 418 + dy, "text-anchor": "middle", class: `svg-silk ${used ? "used" : "idle"}` }, name));
        }
      } else {
        const topPins = [
          [574, "D12", false], [602, "~D11", two], [630, "~D10", true], [658, "~D9", true],
          [686, "D8", false], [714, "D7", false], [742, "~D6", false], [770, "~D5", false],
          [798, "D4", false], [826, "~D3", two], [854, "D2", true], [882, "GND", false],
          [910, "RST", false], [938, "RX0", false], [966, "TX1", false],
        ];
        for (const [x, name, used] of topPins) {
          this._addPad(group, x, 288 + dy, used);
          group.appendChild(el("text", { x, y: 308 + dy, "text-anchor": "middle", class: `svg-silk ${used ? "used" : "idle"}` }, name));
        }

        const botPins = [
          [574, "D13", false], [602, "3V3", false], [630, "REF", false], [658, "A0", false],
          [686, "A1", false], [714, "A2", false], [742, "A3", false], [770, "A4", true],
          [798, "A5", true], [826, "A6", false], [854, "A7", false], [882, "5V", true],
          [910, "RST", false], [938, "GND", true], [966, "VIN", true],
        ];
        for (const [x, name, used] of botPins) {
          this._addPad(group, x, 408 + dy, used);
          group.appendChild(el("text", { x, y: 394 + dy, "text-anchor": "middle", class: `svg-silk ${used ? "used" : "idle"}` }, name));
        }
      }
    }

    _addPad(parent, cx, cy, used) {
      parent.appendChild(el("circle", { cx, cy, r: 4.8, fill: "var(--pad)", opacity: used ? 1 : 0.4 }));
      if (used) parent.appendChild(el("circle", { cx, cy, r: 2.0, fill: "#161a18" }));
    }

    _makeMosfetNode(parent, cx, cy, name, w = 30, h = 20) {
      const box = el("rect", {
        x: cx - w / 2, y: cy - h / 2, width: w, height: h, rx: 3,
        fill: "#262d29", stroke: "#5c6861", "stroke-width": 1.2,
      });
      const label = el("text", {
        x: cx, y: cy + 3, "text-anchor": "middle",
        class: "svg-silk", style: w < 28 ? "font-size:7.6px" : "font-size:8.5px",
      }, name);
      parent.appendChild(box);
      parent.appendChild(label);
      return { box, label };
    }

    _makeLiveBadge(parent, x, y, initialText, width = 110) {
      const g = el("g");
      const bg = el("rect", { x, y, width, height: 21, rx: 4, class: "svg-badge-bg" });
      const txt = el("text", { x: x + width / 2, y: y + 14, "text-anchor": "middle", class: "svg-badge-text" }, initialText);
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
      const two = this.motorCount === 2;

      if (two) {
        this.refs.badgeD9.txt.textContent = `IN1/IN3 (D9/D3): ${e.pwm_in1 || 0} (${(e.duty_in1_pct || 0).toFixed(0)}%)`;
        this.refs.badgeD10.txt.textContent = `IN2/IN4 (D10/D11): ${e.pwm_in2 || 0} (${(e.duty_in2_pct || 0).toFixed(0)}%)`;
        this.refs.badgeInt.txt.textContent = `INT (D2): ${e.taxa_int_hz || 200} Hz · PWM 490 Hz`;
      } else {
        this.refs.badgeD9.txt.textContent = `D9: ${e.pwm_in1 || 0} (${(e.duty_in1_pct || 0).toFixed(0)}%)`;
        this.refs.badgeD10.txt.textContent = `D10: ${e.pwm_in2 || 0} (${(e.duty_in2_pct || 0).toFixed(0)}%)`;
        this.refs.badgeInt.txt.textContent = `INT: ${e.taxa_int_hz || 200} Hz`;
      }
      this.refs.badgeD9.bg.style.stroke = (e.pwm_in1 || 0) > 0 ? "var(--w-in1)" : "var(--rule-strong)";
      this.refs.badgeD10.bg.style.stroke = (e.pwm_in2 || 0) > 0 ? "var(--w-in2)" : "var(--rule-strong)";
      this.refs.badgeInt.bg.style.stroke = e.falha_hardware === "int" ? "#ff3b30" : "var(--w-int)";

      const ph = e.ponte_h || {};
      const phB = e.ponte_h_b || ph;
      const activeColor = ph.modo === "frente" ? "#a987ec" : "#43bbcf";

      const updateQ = (key, active) => {
        const node = this.refs.hbQ[key];
        if (!node) return;
        node.box.setAttribute("fill", active ? activeColor : "#232a26");
        node.box.setAttribute("stroke", active ? "#ffffff" : "#56635b");
        node.label.setAttribute("fill", active ? "#111613" : "#d0d8d3");
      };
      updateQ("q1", Boolean(ph.q1));
      updateQ("q2", Boolean(ph.q2));
      updateQ("q3", Boolean(ph.q3));
      updateQ("q4", Boolean(ph.q4));
      if (two) {
        updateQ("q5", Boolean(phB.q5 ?? ph.q1));
        updateQ("q6", Boolean(phB.q6 ?? ph.q2));
        updateQ("q7", Boolean(phB.q7 ?? ph.q3));
        updateQ("q8", Boolean(phB.q8 ?? ph.q4));
      }

      const setBridgeWire = (wireRef, active, col) => {
        if (!wireRef) return;
        wireRef.setAttribute("opacity", active ? "1" : "0.35");
        wireRef.setAttribute("stroke", active ? col : "var(--w-motor)");
      };

      if (ph.modo === "frente") {
        this.refs.hbModeText.textContent = two
          ? `FRENTE A+B · ${(e.duty_in1_pct || 0).toFixed(0)}%`
          : `FRENTE · Q1+Q4 (${(e.duty_in1_pct || 0).toFixed(0)}%)`;
        if (this.refs.hbArrow) {
          this.refs.hbArrow.textContent = "→→";
          this.refs.hbArrow.setAttribute("fill", "#a987ec");
        }
        setBridgeWire(this.refs.hbCenterWireA, true, "#a987ec");
        setBridgeWire(this.refs.hbCenterWireB, true, "#a987ec");
      } else if (ph.modo === "re") {
        this.refs.hbModeText.textContent = two
          ? `RÉ A+B · ${(e.duty_in2_pct || 0).toFixed(0)}%`
          : `RÉ · Q2+Q3 (${(e.duty_in2_pct || 0).toFixed(0)}%)`;
        if (this.refs.hbArrow) {
          this.refs.hbArrow.textContent = "←←";
          this.refs.hbArrow.setAttribute("fill", "#43bbcf");
        }
        setBridgeWire(this.refs.hbCenterWireA, true, "#43bbcf");
        setBridgeWire(this.refs.hbCenterWireB, true, "#43bbcf");
      } else {
        this.refs.hbModeText.textContent = "RODA LIVRE (0 V)";
        if (this.refs.hbArrow) {
          this.refs.hbArrow.textContent = "—";
          this.refs.hbArrow.setAttribute("fill", "#8c9a92");
        }
        setBridgeWire(this.refs.hbCenterWireA, false, "var(--w-motor)");
        setBridgeWire(this.refs.hbCenterWireB, false, "var(--w-motor)");
      }

      const sentidoLabel = e.sentido_motor === "frente" ? "FRENTE" : e.sentido_motor === "re" ? "RÉ" : "PARADO";
      const vm = typeof e.tensao_motor_v === "number" ? e.tensao_motor_v : 0;
      this.refs.motorStatusText.textContent = `${sentidoLabel} · ${vm >= 0 ? "+" : ""}${vm.toFixed(2)} V`;

      const ang = typeof e.angulo_deg === "number" ? e.angulo_deg : 0;
      this.refs.mpuAngleText.textContent = `θ = ${ang >= 0 ? "+" : ""}${ang.toFixed(2)}°  ·  0x68`;
      const desvio = this.state.desvio_giroscopio_dps;
      const desvioTxt = typeof desvio === "number" ? `${desvio.toFixed(3)} °/s` : "aguardando";
      const esc = Math.round(params.escala_acelerometro || 2);
      this.refs.mpuMetaText.textContent = `DLPF ${e.dlpf_giro_hz || 42} Hz · ±${esc} g · desvio ${desvioTxt}`;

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
      const two = this.motorCount === 2;

      const targetAngle = typeof e.angulo_deg === "number" ? e.angulo_deg : 0;
      this.smoothAngle += (targetAngle - this.smoothAngle) * Math.min(1, dt * 14);
      if (this.refs.mpuHorizon) {
        this.refs.mpuHorizon.group.setAttribute(
          "transform",
          `rotate(${this.smoothAngle.toFixed(2)} 684 ${this.refs.mpuHorizon.cy})`
        );
      }

      const pwmIn1 = e.pwm_in1 || 0;
      const pwmIn2 = e.pwm_in2 || 0;
      const signedPwm = pwmIn1 - pwmIn2;
      const speedNorm = signedPwm / 255;

      if (Math.abs(speedNorm) > 0.01) {
        this.wheelPhase += speedNorm * dt * 420;
        const deg = (this.wheelPhase % 360).toFixed(1);
        if (this.refs.motorRotorA) {
          this.refs.motorRotorA.group.setAttribute("transform", `rotate(${deg} ${this.refs.motorRotorA.cx} ${this.refs.motorRotorA.cy})`);
        }
        if (this.refs.motorRotorB) {
          // Motor B montado espelhado gira em sincronia com a roda esquerda
          this.refs.motorRotorB.group.setAttribute("transform", `rotate(${(-this.wheelPhase % 360).toFixed(1)} ${this.refs.motorRotorB.cx} ${this.refs.motorRotorB.cy})`);
        }
        this._animateTreads(this.refs.wheelTopTreads, this.wheelPhase * 0.28);
        this._animateTreads(this.refs.wheelBotTreads, this.wheelPhase * 0.28);
      }

      this.pulsePhase += dt * (45 + Math.abs(speedNorm) * 140);
      this._animateWirePulse("in1", pwmIn1 > 0, pwmIn1 / 255, this.pulsePhase);
      this._animateWirePulse("in2", pwmIn2 > 0, pwmIn2 / 255, this.pulsePhase);
      if (two) {
        this._animateWirePulse("in3", pwmIn1 > 0, pwmIn1 / 255, this.pulsePhase);
        this._animateWirePulse("in4", pwmIn2 > 0, pwmIn2 / 255, this.pulsePhase);
      }

      const motorAtivo = Math.abs(signedPwm) > 0;
      const dirMotor = signedPwm >= 0 ? -1 : 1;
      this._animateWirePulse("motor_a_top", motorAtivo, Math.abs(speedNorm), this.pulsePhase * dirMotor);
      this._animateWirePulse("motor_a_bot", motorAtivo, Math.abs(speedNorm), this.pulsePhase * dirMotor);
      if (two) {
        this._animateWirePulse("motor_b_top", motorAtivo, Math.abs(speedNorm), this.pulsePhase * dirMotor);
        this._animateWirePulse("motor_b_bot", motorAtivo, Math.abs(speedNorm), this.pulsePhase * dirMotor);
      }

      const intAtivo = conectado && falha !== "int";
      const taxaHz = e.taxa_int_hz || 200;
      this.intPhase += dt * (25 + (taxaHz / 200) * 65);
      this._animateWirePulse("int", intAtivo, 0.72, -this.intPhase);

      const i2cAtivo = conectado && falha !== "i2c" && falha !== "int";
      this.i2cPhase += dt * 78;
      this._animateWirePulse("sda", i2cAtivo, 0.65, this.i2cPhase);
      this._animateWirePulse("scl", i2cAtivo, 0.55, -this.i2cPhase * 1.15);

      this.powerPhase += dt * (18 + Math.abs(speedNorm) * 95);
      this._animateWirePulse("vin", conectado && motorAtivo, 0.35 + Math.abs(speedNorm) * 0.65, this.powerPhase);
      if (this.refs.capGlow) {
        const capOp = motorAtivo ? (0.25 + 0.5 * Math.abs(speedNorm) * (0.65 + 0.35 * Math.sin(now * 0.018))) : 0;
        this.refs.capGlow.setAttribute("opacity", capOp.toFixed(2));
      }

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
        const pos = ((i * spacing + phase) % w + w) % w;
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
      const two = this.motorCount === 2;
      const modoPonte = (e.ponte_h && e.ponte_h.modo) || "roda_livre";
      const modoPonteFmt = modoPonte === "re" ? "ré" : modoPonte === "roda_livre" ? "roda livre" : modoPonte;
      const sentidoFmt = e.sentido_motor === "re" ? "ré" : (e.sentido_motor || "parado");

      const infoMap = {
        circuito: {
          tag: two ? "CIRCUITO · 2 MOTORES" : "CIRCUITO · 1 MOTOR",
          title: `Malha fechada (${placaNome} + MPU6050 + MX1508 · ${two ? "2 motores" : "1 motor"})`,
          body: two
            ? "O MPU6050 avisa cada medição em D2, o Arduino lê por I²C (A4/A5), calcula o PID e aciona os dois canais do MX1508 em paralelo: D9/D10 (Timer 1, 490 Hz) para o Motor A e D3/D11 (Timer 2, 490 Hz) para o Motor B."
            : "O MPU6050 avisa cada medição pelo pino INT (D2), o Arduino lê acelerômetro e giroscópio por I²C (A4/A5), calcula o PID e envia PWM pelos pinos D9/D10 à ponte H MX1508.",
          metrics: [
            `Amostragem: ${e.taxa_int_hz || 200} Hz`,
            `Ângulo θ: ${(e.angulo_deg || 0).toFixed(2)}°`,
            `Motores: ${sentidoFmt}`,
          ],
        },
        arduino: {
          tag: placaNome.toUpperCase(),
          title: `${placaNome} · Microcontrolador ATmega328P (16 MHz)`,
          body: two
            ? "Usa Timer 1 (D9/D10) e Timer 2 (D3/D11), ambos em 490 Hz, garantindo resposta simétrica entre os dois motores sem interferir no Timer 0 (millis/micros)."
            : "Executa o filtro complementar e o controlador PID a cada interrupção em D2. O LED interno L (D13) acende ao equilibrar e pisca na calibração ou em falha.",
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
          title: two ? "Driver Ponte H Dupla MX1508 (canais MOTOR-A e MOTOR-B ativos)" : "Driver Ponte H Dupla MX1508 (canal MOTOR-A ativo)",
          body: two
            ? "Opera os dois canais em ponte H (Q1..Q4 no Motor A e Q5..Q8 no Motor B) com até 1,5 A por canal e tensão máxima de 10 V."
            : "Usa 4 transistores MOSFET em ponte H para inverter a polaridade e modular a tensão da bateria no motor conforme D9 (IN1) e D10 (IN2). Aceita no máximo 10 V.",
          metrics: two
            ? [`Modo A+B: ${modoPonteFmt}`, `IN1/IN3: ${e.pwm_in1 || 0}/255`, `IN2/IN4: ${e.pwm_in2 || 0}/255`]
            : [`Modo: ${modoPonteFmt}`, `IN1: ${e.pwm_in1 || 0}/255`, `IN2: ${e.pwm_in2 || 0}/255`],
        },
        motor_a: {
          tag: two ? "MOTOR A · DIREITA" : "ATUADOR · MOTOR",
          title: two ? "Motor A (DC TT 1:48) · Roda direita — Canal MOTOR-A" : "Motor DC TT (redução 1:48) acoplado às duas rodas",
          body: "Recebe a saída da ponte H já corrigida pela zona morta (pwm_minimo). Quando o robô inclina para a frente (θ > alvo), gira para a frente para recolocar as rodas sob o centro de massa.",
          metrics: [
            `Sentido: ${sentidoFmt}`,
            `Tensão média est.: ${(e.tensao_motor_v || 0).toFixed(2)} V`,
            `PWM: ${e.pwm_ativo || 0}/255`,
          ],
        },
        motor_b: {
          tag: "MOTOR B · ESQUERDA",
          title: "Motor B (DC TT 1:48) · Roda esquerda — Canal MOTOR-B",
          body: "Acionado pelo canal B do MX1508 via pinos D3 (IN3) e D11 (IN4) no Timer 2 (490 Hz). Por ficar montado espelhado em relação ao Motor A, sua polaridade física ou de código acompanha o mesmo sentido de deslocamento.",
          metrics: [
            `Sentido: ${sentidoFmt}`,
            `Tensão média est.: ${(e.tensao_motor_v || 0).toFixed(2)} V`,
            `PWM: ${e.pwm_ativo || 0}/255`,
          ],
        },
        cap_motor: {
          tag: "FILTRO EMI · A",
          title: "Capacitor cerâmico de 100 nF nos terminais do Motor A",
          body: "Atenua ruídos de alta frequência e interferência eletromagnética (EMI) gerados pelas escovas do motor DC, evitando travamentos no barramento I²C.",
          metrics: ["Valor: 100 nF (104)", "Ligação: paralelo a MOTOR-A"],
        },
        cap_motor_b: {
          tag: "FILTRO EMI · B",
          title: "Capacitor cerâmico de 100 nF nos terminais do Motor B",
          body: "Filtra o faiscamento das escovas do segundo motor DC diretamente nos bornes de MOTOR-B, protegendo a comunicação I²C do MPU6050.",
          metrics: ["Valor: 100 nF (104)", "Ligação: paralelo a MOTOR-B"],
        },
        cap_power: {
          tag: "DESACOPLAMENTO",
          title: "Capacitor eletrolítico de 100 µF na alimentação do MX1508",
          body: "Fornece energia instantânea nos picos de partida e reversão simultânea dos motores, impedindo quedas de tensão que reiniciam o Arduino.",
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
          title: "PWM Timer 1 (490 Hz) — Motor A para a frente",
          body: "Ativa a diagonal Q1 + Q4 do canal A da ponte H para girar o Motor A para a frente.",
          metrics: [`PWM: ${e.pwm_in1 || 0}/255`, `Ciclo ativo: ${(e.duty_in1_pct || 0).toFixed(1)}%`, `Tensão média: ${(e.tensao_d9_v || 0).toFixed(2)} V`],
        },
        in2: {
          tag: "PWM · D10 → IN2",
          title: "PWM Timer 1 (490 Hz) — Motor A para trás (ré)",
          body: "Ativa a diagonal Q2 + Q3 do canal A da ponte H para girar o Motor A para trás.",
          metrics: [`PWM: ${e.pwm_in2 || 0}/255`, `Ciclo ativo: ${(e.duty_in2_pct || 0).toFixed(1)}%`, `Tensão média: ${(e.tensao_d10_v || 0).toFixed(2)} V`],
        },
        in3: {
          tag: "PWM · D3 → IN3",
          title: "PWM Timer 2 (490 Hz) — Motor B para a frente",
          body: "Ativa a diagonal Q5 + Q8 do canal B da ponte H na mesma frequência (490 Hz) de D9 para manter os dois motores sincronizados.",
          metrics: [`PWM: ${e.pwm_in3 ?? e.pwm_in1 ?? 0}/255`, `Ciclo ativo: ${(e.duty_in3_pct ?? e.duty_in1_pct ?? 0).toFixed(1)}%`, `Tensão média: ${(e.tensao_d3_v ?? e.tensao_d9_v ?? 0).toFixed(2)} V`],
        },
        in4: {
          tag: "PWM · D11 → IN4",
          title: "PWM Timer 2 (490 Hz) — Motor B para trás (ré)",
          body: "Ativa a diagonal Q6 + Q7 do canal B da ponte H na mesma frequência (490 Hz) de D10.",
          metrics: [`PWM: ${e.pwm_in4 ?? e.pwm_in2 ?? 0}/255`, `Ciclo ativo: ${(e.duty_in4_pct ?? e.duty_in2_pct ?? 0).toFixed(1)}%`, `Tensão média: ${(e.tensao_d11_v ?? e.tensao_d10_v ?? 0).toFixed(2)} V`],
        },
        int: {
          tag: "INTERRUPÇÃO · D2",
          title: "Linha de interrupção externa INT0 (MPU6050 INT → Arduino D2)",
          body: "Pulso de 50 µs a cada nova amostra pronta no sensor. Garante que o PID rode em período constante sem depender de atrasos no loop().",
          metrics: [`Taxa: ${e.taxa_int_hz || 200} Hz`, `Período: ${e.periodo_amostragem_ms || 5} ms`, `Estado: ${e.falha_hardware === "int" ? "FALHA DE PULSO" : "normal"}`],
        },
        sda: {
          tag: "I²C · A4 → SDA",
          title: "Barramento I²C — Linha de Dados Bidirecional (SDA)",
          body: "Transmite os 14 bytes brutos de acelerômetro e giroscópio do MPU6050 para o Arduino a 400 kHz.",
          metrics: ["Clock I²C: 400 kHz", "Endereço: 0x68", `Estado: ${e.falha_hardware === "i2c" ? "FALHA I²C" : "ativo"}`],
        },
        scl: {
          tag: "I²C · A5 → SCL",
          title: "Barramento I²C — Linha de Relógio (SCL)",
          body: "Sincroniza cada bit transferido na linha SDA entre o Arduino (mestre) e o MPU6050 (escravo) a 400 kHz.",
          metrics: ["Clock I²C: 400 kHz", `Estado: ${e.falha_hardware === "i2c" ? "FALHA I²C" : "ativo"}`],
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
          metrics: ["Nominal: 7,4 V", `Carga motor: ${e.pwm_ativo || 0}/255`],
        },
        gnd: {
          tag: "REFERÊNCIA · GND",
          title: "Terra comum (0 V) entre bateria, MX1508, Arduino e MPU6050",
          body: "Sem referência de terra comum, os sinais PWM e I²C não possuem retorno elétrico válido.",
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
          title: "Condutores de potência entre MX1508 e Motor A",
          body: "A polaridade inverte dinamicamente conforme o comando PID. As setas animadas acompanham o sentido instantâneo da corrente.",
          metrics: [`Sentido: ${sentidoFmt}`, `Tensão média: ${(e.tensao_motor_v || 0).toFixed(2)} V`],
        },
        motor_a_bot: {
          tag: "SAÍDA · MOTOR-A",
          title: "Condutores de potência entre MX1508 e Motor A",
          body: "A polaridade inverte dinamicamente conforme o comando PID. O capacitor de 100 nF filtra ruídos das escovas.",
          metrics: [`Sentido: ${sentidoFmt}`, `Tensão média: ${(e.tensao_motor_v || 0).toFixed(2)} V`],
        },
        motor_b_top: {
          tag: "SAÍDA · MOTOR-B",
          title: "Condutores de potência entre MX1508 e Motor B",
          body: "Alimenta o Motor B (roda esquerda) a partir do canal B do MX1508 controlado por D3/D11.",
          metrics: [`Sentido: ${sentidoFmt}`, `Tensão média: ${(e.tensao_motor_v || 0).toFixed(2)} V`],
        },
        motor_b_bot: {
          tag: "SAÍDA · MOTOR-B",
          title: "Condutores de potência entre MX1508 e Motor B",
          body: "Alimenta o Motor B (roda esquerda) com capacitor cerâmico de 100 nF em paralelo contra interferência eletromagnética.",
          metrics: [`Sentido: ${sentidoFmt}`, `Tensão média: ${(e.tensao_motor_v || 0).toFixed(2)} V`],
        },
      };

      this.onSelect(infoMap[this.selectedId] || infoMap.circuito);
    }
  }

  window.CircuitView = CircuitView;
})();
