# 056 Desenhos, gráficos e miniaplicativos nas respostas

Status: fase 1 construída (aguarda a pessoa ver). Fases 2 a 4: plano, aguardam aprovação.

## Objetivo

Um agente mostra um fluxo, uma ilustração ou números como desenho, dentro da resposta, com o visual do Zorel.

## Princípio

**O agente envia dados e intenção; quem desenha é o Zorel.** Código do agente nunca roda na página do app.

## O que já existe (não repetir)

`packages/ui/src/components/chart.tsx` (linhas, com teclado, dica e movimento reduzido), a tabela de tipos
`content-kind.ts`, os visualizadores (`apps/web/src/components/viewers`), `ImageViewer` (zoom e arraste), planilhas e
tabelas vivas em Yjs com permissão por pessoa, `zorel_ask_user` com opções clicáveis.

## Fase 1. Mermaid e SVG

- Um bloco terminado ` ```mermaid `, ou qualquer bloco cujo conteúdo é um SVG, é desenhado: Prévia/Código, copiar,
  baixar, expandir com zoom. Enquanto o bloco é escrito, aparece o código. O que não dá para desenhar mostra o código e avisa.
- Um arquivo `.svg` abre como imagem, com o código ao lado.
- **Segurança:** o desenho entra como `<img>` (`data:`), onde o navegador não roda script nem busca nada na rede. O
  servidor continua sem enviar os bytes de um SVG da pasta do chat: ele viaja como texto. Mermaid em modo `strict`, sem HTML.
- Mermaid (MIT, 12.4.1) só carrega no primeiro diagrama. Cores: as séries do app, com texto escuro sobre elas.
- As instruções do agente dizem que esses blocos são desenhados e que números de gráfico não se inventam.
- Fora: o celular mostra o código; salvar como artefato.

## Fase 2. Gráfico com dados

- **Contrato** `ChartSpec` em `packages/contracts`, com `version`: `kind` (`line`, `bar`, `area`, `pie`, `scatter`), `title`,
  `source`, colunas com tipo e formato (número, moeda, %, data), linhas, e o que vai em cada eixo. Limites: 2.000 linhas,
  8 séries; acima disso o erro diz ao agente para agregar.
- **Ferramenta** `zorel_chart`: o servidor valida e guarda na resposta; um erro volta ao agente, que corrige. O gráfico
  aparece no ponto da resposta em que foi chamado.
- **Desenho** no componente que já existe, ampliado por tipo num registro (`kind` → desenho), sem biblioteca nova.
  Alternativa rejeitada: Vega-Lite (mais tipos, mas pesada, com visual próprio e sem o nosso teclado).
- **Uso:** dica ao passar o mouse e pelo teclado, esconder uma série, ver como tabela, copiar como imagem, abrir como planilha.
- Quando usar: números vão em `zorel_chart`; Mermaid fica para fluxos e linhas do tempo.

## Fase 3. Gráfico ligado

- Os dados são uma referência (`artifactId` + intervalo ou visão) em vez de linhas. Muda junto com a planilha pelo Yjs.
- A permissão é de **quem vê**, conferida no servidor a cada leitura. Sem acesso: o título e um aviso, nunca os números.
- Artefato apagado: a última foto guardada, com a data.

## Fase 4. Miniaplicativos

- Aqui o agente escreve código. Roda num `iframe` de origem isolada (`sandbox="allow-scripts"`, sem `allow-same-origin`),
  com CSP própria sem rede, e fala com o Zorel só por mensagens de um contrato pequeno e validado.
- Mandar uma mensagem ou mudar um dado em nome da pessoa pede confirmação.
- O app de desktop bloqueia `frame-src` hoje: precisa de um protocolo próprio. Exige revisão de segurança antes de construir.

## Aceite da fase 1

- Um SVG com `<script>` aparece e o script não roda; nada dele entra na página como marcação.
- Bloco incompleto ou inválido nunca quebra a resposta.
- Legível no escuro; os botões têm nome para leitor de tela e funcionam pelo teclado.
