# Versão 2: STM32

Pasta reservada para a próxima versão do robô, com um microcontrolador STM32 no lugar do
Arduino Nano. Ainda não há código aqui.

A versão 1 deixou três pontos para esta melhorar:

- **Encoders nas rodas.** Sem eles, o laço de velocidade estima a velocidade pelo comando do
  motor, e o robô deriva pela mesa até encontrar uma borda (teste 11, aos 35 s).
- **Folga do ciclo de controle.** O ATmega328P roda o laço a 200 Hz em ponto flutuante por
  software; um STM32 com FPU (unidade de ponto flutuante) permite frequências maiores e filtros
  mais elaborados.
- **Motores sem zona morta grande.** Os motorredutores TT 1:90 só giram acima de cerca de
  34 de PWM, o que limitou a precisão da sintonia.

Mantendo o mesmo protocolo serial da versão 1, o [`terminal-pid`](../terminal-pid/) e o
[`monitor-web`](../monitor-web/) funcionam sem mudanças.
