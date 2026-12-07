/* global window */
/**
 * Vista lateral física em tempo real do robô equilibrista (Canvas 2D HiDPI).
 * Exibe a inclinação medida (θ), o alvo efetivo, os limites de queda, o giro
 * proporcional da roda no chão e o vetor de esforço comandado ao motor.
 */
(function initRobotViewModule() {
  class RobotView {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.state = null;
      this.smoothAngle = 0;
      this.wheelAngle = 0;
      this.floorOffset = 0;
      this.lastTs = performance.now();
    }

    updateData(snapshot) {
      this.state = snapshot;
    }

    _cssVar(name, fallback) {
      const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return val || fallback;
    }

    tick(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
      this.lastTs = now;

      const dpr = window.devicePixelRatio || 1;
      const cssW = this.canvas.clientWidth || 420;
      const cssH = 232;
      if (this.canvas.width !== Math.round(cssW * dpr) || this.canvas.height !== Math.round(cssH * dpr)) {
        this.canvas.width = Math.round(cssW * dpr);
        this.canvas.height = Math.round(cssH * dpr);
      }

      const ctx = this.ctx;
      ctx.save();
      ctx.scale(dpr, dpr);

      const bg = this._cssVar("--ground", "#0e1310");
      const ink = this._cssVar("--ink", "#e4ece7");
      const muted = this._cssVar("--muted", "#92a298");
      const rule = this._cssVar("--rule", "#28342d");
      const ok = this._cssVar("--ok", "#38c97a");
      const warn = this._cssVar("--warn", "#e8b92a");
      const err = this._cssVar("--err", "#f0584e");

      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, cssW, cssH);

      const s = this.state || {};
      const e = s.eletrico || {};
      const p = s.parametros || {};

      const targetAng = typeof e.angulo_deg === "number" ? e.angulo_deg : 0;
      const alvoDeg = typeof e.alvo_efetivo_deg === "number" ? e.alvo_efetivo_deg : 0;
      const quedaDeg = typeof p.angulo_queda === "number" ? p.angulo_queda : 35;
      const signedPwm = (e.pwm_in1 || 0) - (e.pwm_in2 || 0);
      const speedNorm = signedPwm / 255;

      this.smoothAngle += (targetAng - this.smoothAngle) * Math.min(1, dt * 15);
      this.wheelAngle += speedNorm * dt * 11;
      this.floorOffset = (this.floorOffset - speedNorm * dt * 150) % 28;

      const cx = cssW * 0.5;
      const floorY = cssH - 36;
      const wheelR = 26;
      const axleY = floorY - wheelR;

      // Setores angulares de segurança (±angulo_queda e ±3° rearmar)
      const arcR = 132;
      const quedaRad = (Math.min(85, quedaDeg) * Math.PI) / 180;
      const alvoRad = (alvoDeg * Math.PI) / 180;
      const verticalBase = -Math.PI / 2;

      // Zona de queda (vermelho sutil fora dos limites)
      ctx.fillStyle = "rgba(240, 88, 78, 0.08)";
      ctx.beginPath();
      ctx.moveTo(cx, axleY);
      ctx.arc(cx, axleY, arcR, verticalBase + alvoRad + quedaRad, 0);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(cx, axleY);
      ctx.arc(cx, axleY, arcR, Math.PI, verticalBase + alvoRad - quedaRad);
      ctx.closePath();
      ctx.fill();

      // Zona de rearme (±3°)
      ctx.fillStyle = "rgba(56, 201, 122, 0.10)";
      const rearmRad = (3 * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(cx, axleY);
      ctx.arc(cx, axleY, arcR, verticalBase + alvoRad - rearmRad, verticalBase + alvoRad + rearmRad);
      ctx.closePath();
      ctx.fill();

      // Arco graduado
      ctx.strokeStyle = rule;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, axleY, arcR, Math.PI + 0.12, -0.12);
      ctx.stroke();

      // Linhas de limite de queda
      ctx.save();
      ctx.strokeStyle = "rgba(240, 88, 78, 0.55)";
      ctx.setLineDash([4, 4]);
      for (const sgn of [-1, 1]) {
        const a = verticalBase + alvoRad + sgn * quedaRad;
        ctx.beginPath();
        ctx.moveTo(cx, axleY);
        ctx.lineTo(cx + Math.cos(a) * arcR, axleY + Math.sin(a) * arcR);
        ctx.stroke();
      }
      ctx.restore();

      // Vertical 0°
      ctx.save();
      ctx.strokeStyle = rule;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(cx, axleY);
      ctx.lineTo(cx, axleY - arcR - 10);
      ctx.stroke();
      ctx.restore();

      // Alvo efetivo (angulo_equilibrio + termo_V)
      ctx.save();
      ctx.strokeStyle = warn;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 3]);
      const aAlvo = verticalBase + alvoRad;
      ctx.beginPath();
      ctx.moveTo(cx, axleY);
      ctx.lineTo(cx + Math.cos(aAlvo) * (arcR + 6), axleY + Math.sin(aAlvo) * (arcR + 6));
      ctx.stroke();
      ctx.restore();

      // Chão com marcações deslizantes
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(14, floorY);
      ctx.lineTo(cssW - 14, floorY);
      ctx.stroke();

      ctx.strokeStyle = rule;
      ctx.lineWidth = 1.2;
      for (let x = 20 + ((this.floorOffset % 28) + 28) % 28; x < cssW - 18; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x, floorY);
        ctx.lineTo(x - 6, floorY + 7);
        ctx.stroke();
      }

      // Etiquetas frente / trás
      ctx.fillStyle = muted;
      ctx.font = '10.5px "IBM Plex Mono", monospace';
      ctx.textAlign = "left";
      ctx.fillText("← RÉ (−)", 16, floorY - 7);
      ctx.textAlign = "right";
      ctx.fillText("FRENTE (+) →", cssW - 16, floorY - 7);

      // ================================================================
      // CHASSI DO ROBÔ (ROTACIONADO EM θ EM TORNO DO EIXO DA RODA)
      // ================================================================
      ctx.save();
      ctx.translate(cx, axleY);
      ctx.rotate((this.smoothAngle * Math.PI) / 180);

      const fallen = s.fase_firmware === "caido" || s.fase_firmware === "erro";
      const bodyStroke = fallen ? err : (s.fase_firmware === "equilibrando" ? ok : muted);

      // Colunas verticais do chassi (hastes 1/4")
      ctx.strokeStyle = "#8a9890";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-16, -6);
      ctx.lineTo(-16, -124);
      ctx.moveTo(16, -6);
      ctx.lineTo(16, -124);
      ctx.stroke();

      // Nível inferior (MPU6050 logo acima/próximo ao eixo)
      ctx.fillStyle = "#3f3c94";
      ctx.fillRect(-15, -34, 30, 9);
      // Seta Y apontando para a frente (+X)
      ctx.strokeStyle = "#f3f0e4";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-6, -38);
      ctx.lineTo(9, -38);
      ctx.lineTo(5, -41);
      ctx.moveTo(9, -38);
      ctx.lineTo(5, -35);
      ctx.stroke();

      // Nível médio (MX1508)
      ctx.fillStyle = "#a5302b";
      ctx.fillRect(-20, -76, 40, 11);

      // Nível superior (Arduino + LED D13)
      ctx.fillStyle = "#12617d";
      ctx.fillRect(-22, -110, 44, 11);

      // LED D13 no topo do Arduino
      const ledState = e.led_d13 || "apagado";
      let ledColor = "#3c4540";
      if (ledState === "aceso") ledColor = "#f2b84b";
      else if (ledState === "piscando") ledColor = Math.floor(now / 250) % 2 === 0 ? "#f2b84b" : "#3c4540";
      else if (ledState === "erro") ledColor = Math.floor(now / 110) % 2 === 0 ? "#ff3b30" : "#3c4540";
      ctx.fillStyle = ledColor;
      ctx.beginPath();
      ctx.arc(14, -104.5, 3.2, 0, Math.PI * 2);
      ctx.fill();

      // Bateria 2S (2 × 18650) no topo — eleva o centro de massa
      ctx.fillStyle = "#2b6b4c";
      ctx.strokeStyle = bodyStroke;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(-24, -138, 48, 22, 4);
      ctx.fill();
      ctx.stroke();

      // Marcador do centro de massa
      ctx.fillStyle = "#f3f0e4";
      ctx.beginPath();
      ctx.arc(0, -127, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#111613";
      ctx.beginPath();
      ctx.moveTo(0, -127);
      ctx.arc(0, -127, 4, 0, Math.PI / 2);
      ctx.moveTo(0, -127);
      ctx.arc(0, -127, 4, Math.PI, Math.PI * 1.5);
      ctx.fill();

      ctx.restore();

      // ================================================================
      // RODA GIRATÓRIA
      // ================================================================
      ctx.save();
      ctx.translate(cx, axleY);
      ctx.rotate(this.wheelAngle);

      ctx.fillStyle = "#1f2622";
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, wheelR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Raios da roda
      ctx.strokeStyle = "#8a9a92";
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 6, Math.sin(a) * 6);
        ctx.lineTo(Math.cos(a) * (wheelR - 5), Math.sin(a) * (wheelR - 5));
        ctx.stroke();
      }
      ctx.fillStyle = "#d8ac4e";
      ctx.beginPath();
      ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Vetor de força do motor abaixo do chão
      if (Math.abs(speedNorm) > 0.02) {
        const arrowLen = Math.max(16, Math.abs(speedNorm) * 110);
        const dir = speedNorm >= 0 ? 1 : -1;
        const yVec = floorY + 18;
        const col = dir > 0 ? "#a987ec" : "#43bbcf";
        ctx.strokeStyle = col;
        ctx.fillStyle = col;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx, yVec);
        ctx.lineTo(cx + dir * arrowLen, yVec);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(cx + dir * (arrowLen + 7), yVec);
        ctx.lineTo(cx + dir * (arrowLen - 2), yVec - 5);
        ctx.lineTo(cx + dir * (arrowLen - 2), yVec + 5);
        ctx.closePath();
        ctx.fill();

        ctx.font = '10.5px "IBM Plex Mono", monospace';
        ctx.textAlign = dir > 0 ? "left" : "right";
        ctx.fillText(
          `${dir > 0 ? "IN1" : "IN2"} ${Math.round(Math.abs(speedNorm) * 100)}%`,
          cx + dir * (arrowLen + 11),
          yVec + 3.5
        );
      } else {
        ctx.fillStyle = muted;
        ctx.font = '10.5px "IBM Plex Mono", monospace';
        ctx.textAlign = "center";
        ctx.fillText("motor em roda livre (PWM 0)", cx, floorY + 21);
      }

      // Nota de limite de queda no canto superior esquerdo
      ctx.fillStyle = muted;
      ctx.font = '10.5px "IBM Plex Mono", monospace';
      ctx.textAlign = "left";
      ctx.fillText(`queda: ±${quedaDeg.toFixed(0)}°`, 12, 18);
      ctx.textAlign = "right";
      const omegaRaw = Number(e.velocidade_angular_dps || 0);
      const omegaFmt = Math.abs(omegaRaw) < 0.5 ? 0 : Math.round(omegaRaw);
      ctx.fillText(`ω ≈ ${omegaFmt} °/s`, cssW - 12, 18);

      ctx.restore();
    }
  }

  window.RobotView = RobotView;
})();
