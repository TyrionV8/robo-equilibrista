/* global window */
/**
 * Visualizador de ondas PWM (D9 / D10) e osciloscópio multicanal em tempo real.
 */
(function initScopeModule() {
  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }

  class PwmWaveView {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.state = null;
      this.motorCount = 2;
      this.phase = 0;
      this.lastTs = performance.now();
    }

    setMotorCount(count) {
      this.motorCount = count === 1 ? 1 : 2;
    }

    updateData(snapshot) {
      this.state = snapshot;
    }

    tick(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
      this.lastTs = now;
      this.phase = (this.phase + dt * 1.6) % 1;

      const dpr = window.devicePixelRatio || 1;
      const cssW = this.canvas.clientWidth || 420;
      const cssH = 114;
      if (this.canvas.width !== Math.round(cssW * dpr) || this.canvas.height !== Math.round(cssH * dpr)) {
        this.canvas.width = Math.round(cssW * dpr);
        this.canvas.height = Math.round(cssH * dpr);
      }

      const ctx = this.ctx;
      ctx.save();
      ctx.scale(dpr, dpr);

      const bg = cssVar("--ground", "#0e1310");
      const rule = cssVar("--rule", "#28342d");
      const muted = cssVar("--muted", "#92a298");
      const colIn1 = cssVar("--w-in1", "#a987ec");
      const colIn2 = cssVar("--w-in2", "#43bbcf");

      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, cssW, cssH);

      const e = (this.state && this.state.eletrico) || {};
      const lblFrente = this.motorCount === 2 ? "D9/D3 · IN1/IN3" : "D9 · IN1 (frente)";
      const lblRe = this.motorCount === 2 ? "D10/D11 · IN2/IN4" : "D10 · IN2 (ré)";
      this._drawChannel(ctx, {
        x: 10, y: 10, w: cssW - 20, h: 42,
        label: lblFrente,
        duty: (e.pwm_in1 || 0) / 255,
        pwm: e.pwm_in1 || 0,
        volts: e.tensao_d9_v || 0,
        color: colIn1,
        rule, muted,
      });

      this._drawChannel(ctx, {
        x: 10, y: 62, w: cssW - 20, h: 42,
        label: lblRe,
        duty: (e.pwm_in2 || 0) / 255,
        pwm: e.pwm_in2 || 0,
        volts: e.tensao_d10_v || 0,
        color: colIn2,
        rule, muted,
      });

      ctx.restore();
    }

    _drawChannel(ctx, cfg) {
      const { x, y, w, h, label, duty, pwm, volts, color, rule, muted } = cfg;
      const waveX = x + 116;
      const waveW = Math.max(80, w - 188);
      const topY = y + 7;
      const botY = y + h - 7;

      // Rótulo do canal à esquerda
      ctx.fillStyle = duty > 0 ? color : muted;
      ctx.font = '600 11px "IBM Plex Mono", monospace';
      ctx.textAlign = "left";
      ctx.fillText(label, x, y + 18);
      ctx.fillStyle = muted;
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.fillText(`0–5 V · ${volts.toFixed(2)} V`, x, y + 33);

      // Moldura da onda
      ctx.strokeStyle = rule;
      ctx.lineWidth = 1;
      ctx.strokeRect(waveX, y + 2, waveW, h - 4);

      // Onda quadrada PWM animada (5 ciclos visíveis)
      const cycles = 5;
      const cycleW = waveW / cycles;
      ctx.save();
      ctx.beginPath();
      ctx.rect(waveX + 1, y + 3, waveW - 2, h - 6);
      ctx.clip();

      ctx.strokeStyle = color;
      ctx.lineWidth = duty > 0 ? 2.2 : 1.4;
      ctx.globalAlpha = duty > 0 ? 1 : 0.38;
      ctx.beginPath();

      if (duty <= 0.002) {
        ctx.moveTo(waveX, botY);
        ctx.lineTo(waveX + waveW, botY);
      } else if (duty >= 0.998) {
        ctx.moveTo(waveX, topY);
        ctx.lineTo(waveX + waveW, topY);
      } else {
        const shift = -this.phase * cycleW;
        for (let i = -1; i <= cycles + 1; i++) {
          const sx = waveX + shift + i * cycleW;
          const highEnd = sx + cycleW * duty;
          const nextSx = sx + cycleW;
          if (i === -1) {
            ctx.moveTo(sx, botY);
          }
          ctx.lineTo(sx, topY);
          ctx.lineTo(highEnd, topY);
          ctx.lineTo(highEnd, botY);
          ctx.lineTo(nextSx, botY);
        }
      }
      ctx.stroke();
      ctx.restore();

      // Leitura numérica à direita
      ctx.fillStyle = duty > 0 ? color : muted;
      ctx.font = '600 11.5px "IBM Plex Mono", monospace';
      ctx.textAlign = "right";
      ctx.fillText(`${Math.round(duty * 100)}%`, x + w, y + 18);
      ctx.fillStyle = muted;
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.fillText(`PWM ${pwm}`, x + w, y + 33);
    }
  }

  class TelemetryScope {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.samples = [];
      this.maxSamples = 220;
      this.paused = false;
      this.channels = {
        angulo: true,
        alvo: true,
        comando_motor: true,
        comando_pid: false,
        termo_D: false,
      };
    }

    setHistory(list) {
      if (this.paused || !Array.isArray(list)) return;
      this.samples = list.slice(-this.maxSamples);
    }

    pushSample(pt) {
      if (this.paused) return;
      this.samples.push(pt);
      if (this.samples.length > this.maxSamples) {
        this.samples.shift();
      }
    }

    clear() {
      this.samples = [];
    }

    setPaused(paused) {
      this.paused = Boolean(paused);
    }

    setChannel(name, visible) {
      this.channels[name] = Boolean(visible);
    }

    render() {
      const dpr = window.devicePixelRatio || 1;
      const cssW = this.canvas.clientWidth || 420;
      const cssH = 168;
      if (this.canvas.width !== Math.round(cssW * dpr) || this.canvas.height !== Math.round(cssH * dpr)) {
        this.canvas.width = Math.round(cssW * dpr);
        this.canvas.height = Math.round(cssH * dpr);
      }

      const ctx = this.ctx;
      ctx.save();
      ctx.scale(dpr, dpr);

      const bg = cssVar("--ground", "#0e1310");
      const rule = cssVar("--rule", "#28342d");
      const muted = cssVar("--muted", "#92a298");

      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, cssW, cssH);

      const padL = 38;
      const padR = 38;
      const padT = 12;
      const padB = 18;
      const plotW = Math.max(40, cssW - padL - padR);
      const plotH = Math.max(40, cssH - padT - padB);
      const midY = padT + plotH / 2;

      // Grade horizontal
      ctx.strokeStyle = rule;
      ctx.lineWidth = 1;
      for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
        const y = padT + frac * plotH;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
      }

      // Eixo esquerdo: Ângulo (±40°)
      ctx.fillStyle = muted;
      ctx.font = '9.5px "IBM Plex Mono", monospace';
      ctx.textAlign = "right";
      ctx.fillText("+40°", padL - 5, padT + 4);
      ctx.fillText("0°", padL - 5, midY + 3);
      ctx.fillText("-40°", padL - 5, padT + plotH + 3);

      // Eixo direito: Comando (±255)
      ctx.textAlign = "left";
      ctx.fillText("+255", padL + plotW + 5, padT + 4);
      ctx.fillText("0", padL + plotW + 5, midY + 3);
      ctx.fillText("-255", padL + plotW + 5, padT + plotH + 3);

      if (this.samples.length < 2) {
        ctx.fillStyle = muted;
        ctx.font = '11.5px "IBM Plex Sans", sans-serif';
        ctx.textAlign = "center";
        ctx.fillText("Aguardando amostras de telemetria...", padL + plotW / 2, midY - 6);
        ctx.restore();
        return;
      }

      const drawSeries = (key, range, color, dashed = false, lineWidth = 1.8) => {
        if (!this.channels[key]) return;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = lineWidth;
        if (dashed) ctx.setLineDash([4, 3]);
        ctx.beginPath();
        const n = this.samples.length;
        for (let i = 0; i < n; i++) {
          const val = Number(this.samples[i][key] || 0);
          const norm = Math.max(-1, Math.min(1, val / range));
          const x = padL + (i / (this.maxSamples - 1)) * plotW + ((this.maxSamples - n) / (this.maxSamples - 1)) * plotW;
          const y = midY - norm * (plotH / 2);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      };

      drawSeries("comando_pid", 255, "#43bbcf", true, 1.4);
      drawSeries("termo_D", 255, "#ec7db9", false, 1.3);
      drawSeries("comando_motor", 255, "#a987ec", false, 1.8);
      drawSeries("alvo", 40, "#e8b92a", true, 1.5);
      drawSeries("angulo", 40, "#4dba7e", false, 2.2);

      // Rodapé de status do osciloscópio
      ctx.fillStyle = muted;
      ctx.font = '9.5px "IBM Plex Mono", monospace';
      ctx.textAlign = "left";
      ctx.fillText(`${this.samples.length} amostras${this.paused ? " · PAUSADO" : ""}`, padL, cssH - 4);

      ctx.restore();
    }
  }

  window.PwmWaveView = PwmWaveView;
  window.TelemetryScope = TelemetryScope;
})();
