<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/banner-escuro.svg">
  <img alt="Robô equilibrista: pêndulo invertido de duas rodas, estabilizado por um controlador PID. Arduino Nano, MPU6050, MX1508 e duas células 18650." src="docs/banner-claro.svg" width="100%">
</picture>

<p align="center">
  <a href="arduino-nano/"><img alt="Firmware: Arduino Nano" src="https://img.shields.io/badge/firmware-Arduino%20Nano-00878F?style=flat-square"></a>
  <a href="https://tyrionv8.github.io/robo-equilibrista/"><img alt="Monitor web: abrir no navegador" src="https://img.shields.io/badge/monitor%20web-abrir%20no%20navegador-257de0?style=flat-square"></a>
  <a href="LICENSE"><img alt="Licença MIT" src="https://img.shields.io/badge/licen%C3%A7a-MIT-59636e?style=flat-square"></a>
</p>

Um robô de duas rodas que fica em pé sozinho. Fisicamente, é um **pêndulo invertido**: o
peso está acima do eixo, então qualquer inclinação tende a crescer. A cada 5 ms, um sensor
inercial mede a inclinação e um controlador **PID** (proporcional-integral-derivativo)
decide quanto girar as rodas para ficar sob o centro de massa.

Este repositório reúne o firmware, o circuito, a estrutura impressa, a modelagem, os dados
de sintonia e as duas ferramentas de ajuste do robô.

<p align="center">
  <img src="docs/teste11.gif" alt="Vídeo do teste 11: o robô recebe um empurrão com o dedo e volta ao lugar, ao lado do gráfico da inclinação medida em tempo real" width="100%">
</p>

<p align="center"><sub>Teste 11, gravado pela webcam e sincronizado com a telemetria do próprio robô. Aos 11,6 s, um empurrão com o dedo: ele volta ao lugar em meio segundo.</sub></p>

## Resultado

| 0,51° | 100% | 41,8 s |
|:---:|:---:|:---:|
| desvio padrão da inclinação no teste 9 | em pé nos 23 s analisados dos testes 9 e 11 | seguidos em pé no teste 11, até sair da mesa |

O teste 11 inteiro, do primeiro segundo até a queda: o robô foi empurrado, puxado pelo cabo
USB e só caiu quando uma roda saiu da mesa.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/teste11-escuro.svg">
  <img alt="Inclinação no teste 11: 41,8 s seguidos em pé, dentro de ±1° quase todo o tempo; empurrão com o dedo aos 11,6 s (−1,81°, de volta em 0,46 s); desvio padrão de 0,57° entre 15 e 34 s; puxão do cabo USB aos 35,7 s (+11,95°, abaixo de 1° de novo em 1,7 s); queda aos 41,96 s quando a roda saiu da mesa" src="docs/teste11-claro.svg" width="100%">
</picture>

Onze testes em uma manhã, cada um com vídeo e telemetria, levaram da oscilação inicial à
configuração final: **Kp 32, Ki 70, Kd 1,80**, com filtro de 70 Hz no termo derivativo e
PWM (modulação por largura de pulso) mínimo de 34.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/evolucao-testes-escuro.svg">
  <img alt="Desvio padrão da inclinação em cada teste: os testes 9 e 11, com a configuração final, ficam em 0,51° e 0,53°; os demais entre 1,36° e 4,80°" src="docs/evolucao-testes-claro.svg" width="100%">
</picture>

O registro completo, com o que cada teste ensinou, está em
[`arduino-nano/sintonia`](arduino-nano/sintonia/).

## Como funciona

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/malha-controle-escuro.svg">
  <img alt="Malha de controle: o MPU6050 mede ω e aceleração; o filtro complementar estima θ; o PID calcula o comando u; a zona morta converte em PWM; a ponte H MX1508 aciona os motores TT; o corpo do robô inclina e o sensor mede de novo. Um laço de velocidade desloca o alvo do PID." src="docs/malha-controle-claro.svg" width="100%">
</picture>

1. **Medir.** O MPU6050 avisa o Arduino por interrupção a cada 5 ms. O giroscópio é preciso
   em intervalos curtos e o acelerômetro não acumula erro; o filtro complementar junta os dois
   (98% giroscópio, 2% acelerômetro).
2. **Decidir.** O PID soma três reações ao erro de inclinação: proporcional ao quanto o robô
   está inclinado, à soma desse erro no tempo e à velocidade com que ele cai. O termo
   derivativo usa o giroscópio direto, sem derivar o ângulo, o que evita amplificar ruído.
3. **Agir.** O comando passa por uma compensação da zona morta dos motores e vira PWM na
   ponte H. Sem encoders, um laço externo estima a velocidade pelo próprio comando e inclina o
   alvo para trás, freando o robô.

A análise em frequência que acompanha a sintonia está em
[`arduino-nano/modelagem`](arduino-nano/modelagem/).

## Conteúdo

| Pasta | O que tem | Situação |
|---|---|---|
| [`arduino-nano/`](arduino-nano/) | Versão 1: firmware, ligações, estrutura 3D, modelagem e sintonia | Funcionando |
| [`terminal-pid/`](terminal-pid/) | `pid-robot`, ajuste ao vivo pelo terminal | Funcionando |
| [`monitor-web/`](monitor-web/) | Circuito animado, telemetria e simulador no navegador | Funcionando |
| [`stm32/`](stm32/) | Versão 2, com microcontrolador STM32 | Planejada |
| [`docs/`](docs/) | Figuras deste README e o script que as gera a partir da telemetria | — |

## Começar

**1. Montar e gravar.** As peças, as ligações e os comandos de gravação estão em
[`arduino-nano/`](arduino-nano/). Com o [Arduino CLI](https://arduino.github.io/arduino-cli/):

```bash
arduino-cli compile --fqbn arduino:avr:nano:cpu=atmega328 arduino-nano/firmware/robo_equilibrista
```

```bash
arduino-cli upload -p /dev/ttyUSB0 --fqbn arduino:avr:nano:cpu=atmega328 arduino-nano/firmware/robo_equilibrista
```

**2. Ajustar.** Escolha uma das ferramentas. As duas falam o mesmo protocolo serial e não
precisam de bibliotecas além do Python 3.

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="terminal-pid/"><img src="terminal-pid/captura-terminal.png" alt="pid-robot no terminal"></a>
      <br><b><a href="terminal-pid/">Terminal PID</a></b><br>
      Ajuste por teclado, com a explicação de cada parâmetro e a telemetria na tela.
      <pre>python3 terminal-pid/pid-robot</pre>
    </td>
    <td width="50%" valign="top">
      <a href="monitor-web/"><img src="monitor-web/captura-monitor.png" alt="Monitor web com o circuito animado"></a>
      <br><b><a href="monitor-web/">Monitor web</a></b><br>
      Circuito animado, osciloscópio e simulador. Abre direto no
      <a href="https://tyrionv8.github.io/robo-equilibrista/">navegador</a> (Chrome ou Edge, por Web Serial) ou localmente:
      <pre>python3 monitor-web/robo_visual.py</pre>
    </td>
  </tr>
</table>

**3. Equilibrar.** Siga o [primeiro uso](arduino-nano/README.md#primeiro-uso): conferir os
sentidos, marcar o equilíbrio e subir os ganhos. A configuração final é um bom ponto de
partida para um robô parecido.

## Créditos

- Projeto feito em dupla por Davi Monteiro Alves ([@TyrionV8](https://github.com/TyrionV8)) e
  Letícia Lima dos Santos ([@Leticia-lIima](https://github.com/Leticia-lIima)).
- Código e circuito: Davi Monteiro Alves.
- Estrutura para impressão 3D: [Self-balancing robot framework](https://www.thingiverse.com/thing:7091364),
  de Mczapla (CC BY-SA 4.0), disponibilizada pelo professor Roberto.

O código está sob a [licença MIT](LICENSE). Os arquivos da estrutura 3D mantêm a licença
original, em [`arduino-nano/estrutura-3d`](arduino-nano/estrutura-3d/).
