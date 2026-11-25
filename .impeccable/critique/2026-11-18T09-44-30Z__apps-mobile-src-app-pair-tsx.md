---
target: tela de pareamento, etapa do código (manual)
total_score: 22
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 2
timestamp: 2026-11-18T09-44-30Z
slug: apps-mobile-src-app-pair-tsx
---
Method: dual-agent (A: revisão de design · B: detector determinístico), avaliações isoladas.

Design Health Score (modo Operate, 10 heurísticas aplicáveis): 22/40 (55%), Aceitável.

| # | Heurística | Nota | Problema principal |
|---|---|---|---|
| 1 | Visibilidade do status | 2 | Botão Conectar apagado, sem dizer o que falta |
| 2 | Relação com o mundo real | 2 | "Recebi um convite" leva a "Digite o código" |
| 3 | Controle do usuário | 3 | Voltar funciona; valores mantidos |
| 4 | Consistência | 2 | Pedido do nome muda de forma entre etapas |
| 5 | Prevenção de erros | 2 | Nome obrigatório sem marcação |
| 6 | Reconhecer em vez de lembrar | 2 | Campo de nome sem exemplo |
| 7 | Flexibilidade | 2 | Caminho único, sem escanear nesta etapa |
| 8 | Estética e minimalismo | 3 | Sóbria; linha vazia parece bug |
| 9 | Recuperação de erros | 2 | Erro agrupado sem contorno; aviso longe do botão |
| 10 | Ajuda | 2 | Dica contextual só no endereço |

Veredito: intercambiável na forma; Zorel só no texto.
Detector: 0 achados (regras web, peso baixo para RN).

Prioridades:
- P1: caminho do convite leva a "Digite o código" sem motivo.
- P1: Connect apagado sem dizer o que falta.
- P2: linhas agrupadas sem cara de campo; erros pouco visíveis.
- P2: pedido do nome com formas diferentes.
- P3: rótulos menores que valores.
