# CRM Luca Ternes — Fase 0 + 1

Sistema de controle de consultorias (Brasil e Estados Unidos).
Cloudflare Pages + Pages Functions + D1. Sem CLI: tudo pelo navegador.

## Como subir

**1. Criar o repositório no GitHub**
Suba estes arquivos mantendo a estrutura:

```
schema.sql
schema-uma-linha.sql
migrate-01.sql … migrate-10.sql
functions/_middleware.js
functions/api/[[path]].js
public/index.html
public/app.js
public/manifest.webmanifest
public/form/index.html
public/img/
seed/crm-luca-anamneses.json
worker-cron/index.js
```

**2. Criar o banco D1**
Cloudflare → Workers & Pages → D1 → *Create database* → nome `crm-luca`.
Abra a aba **Console** do banco, cole todo o conteúdo de `schema.sql` e execute.
O arquivo não tem comentários — o console do D1 rejeita `--`.

Se o console reclamar de vários comandos de uma vez, use
`schema-uma-linha.sql`: são 78 linhas, cada uma um comando completo.
Cole na ordem, de cima para baixo. Rodar de novo não quebra nada.

**3. Criar o projeto no Pages**
Workers & Pages → Create → Pages → Connect to Git → escolha o repositório.

- Framework preset: **None**
- Build command: *(vazio)*
- Build output directory: **`public`**

**4. Conectar o banco**
Settings → Functions → D1 database bindings → Add:

- Variable name: **`DB`** (exatamente assim)
- D1 database: `crm-luca`

Salve e faça um novo deploy (Deployments → Retry deployment).

**5. Criar o armazenamento dos anexos (R2)**
É onde ficam os PDFs de dieta e treino. O banco D1 guarda só a ficha do
anexo; o arquivo em si vai para o R2.

Cloudflare → R2 → *Create bucket* → nome `crm-luca-arquivos`.
Depois, no projeto Pages: Settings → Functions → R2 bucket bindings → Add:

- Variable name: **`ARQUIVOS`** (exatamente assim)
- R2 bucket: `crm-luca-arquivos`

Sem esse binding o CRM funciona inteiro, só a aba "Planos e anexos" avisa
que o armazenamento não está conectado.

**6. Primeiro acesso**
Abra a URL do Pages. A tela pede para criar o usuário administrador —
e-mail e senha do Luca. A partir daí é login normal.

## Importar os dados atuais (planilha oficial)

A base vem da aba **Clientes** da planilha oficial — não da aba CRM, que tem
linhas com `#REF!`, nem da aba Faturamento, que zera os últimos meses.

Regras que a importação aplica, as mesmas que a planilha documenta na aba Config:

- **Identidade é o nome.** O código se repete entre pessoas diferentes, então
  nome igual = renovação: vira um segundo contrato na mesma ficha.
- **A forma de pagamento define a moeda.** Zelle e PayPal em dólar, Pix, Asaas
  e Infinity em real, "Libras- Paypal" em libra, "Euros - paypal" em euro.
- **"Valor recebido R$" está em reais mesmo nos contratos em dólar.** A razão
  entre recebido e cobrado é a taxa que o Luca usou (5,0 · 5,2 · 5,5), e é essa
  taxa que entra no CRM — por isso o total em reais bate com o da planilha.
  Algumas linhas estão anotadas como Pix mas a razão de 5,5 mostra que foram
  cobradas em dólar; a importação corrige a moeda nessas.
- **Plano que só existe na planilha é criado no cadastro**, sem preço, para o
  contrato não ficar órfão na tela de Planos.
- **Contrato encerrado não vira cobrança.** O que sobrou é histórico (desconto,
  acerto por fora), não dívida a perseguir. Parceria e cortesia não geram parcela.

## Importar os dados atuais

Tela **Configurações → Importar dados**. O arquivo é enviado em blocos
automaticamente, não precisa dividir nada.

1. Tipo **Pacientes e contratos** → arquivo `crm-luca-pacientes.json`
   (417 linhas da aba Clientes: cadastro, plano, datas, valores, parcelas,
   a taxa de câmbio de cada contrato e os pagamentos já recebidos)
2. Tipo **Anamneses** → arquivo `seed/crm-luca-anamneses.json`
   (340 respostas do formulário BR)

   A anamnese não entra só como anexo: ela **completa a ficha**. Altura,
   nascimento, CPF, Instagram, e-mail, telefone, profissão, endereço e
   objetivo preenchem o que estiver em branco no cadastro — o que o Luca
   digitou à mão continua valendo. O peso informado vira a primeira ficha
   de consulta de quem ainda não tem nenhuma.

   **Como a resposta acha o paciente.** O COD do Luca é o número da linha
   na planilha de respostas, mas a numeração não é uniforme: no começo o
   COD é a linha menos um, e a partir de certo ponto passa a ser a linha.
   Existem ainda dois formulários, BR e US, cada um com sua contagem — o
   COD 100 de um não é o COD 100 do outro. Por isso cada resposta só é
   ligada quando há prova: o primeiro nome bate com o do cliente, ou o
   contrato começa até 7 dias depois do formulário. Duas respostas de
   pessoas diferentes disputando o mesmo paciente derrubam a mais fraca.
   Sem prova, a resposta entra no sistema sem dono — é melhor do que
   pendurar a ficha de saúde de alguém na pessoa errada.

   **Fichas sem dono.** Elas não somem: a tela de Pacientes mostra um aviso
   com a contagem, e o botão *Ver e ligar* abre a lista com nome, e-mail,
   telefone e data de cada resposta. Em cada linha ele escolhe o paciente e
   clica em Ligar — a ficha gruda, o cadastro é completado e a primeira
   consulta é criada com o peso do formulário, igual à importação. O × ao
   lado descarta a resposta que não é de ninguém (lead que não fechou).

Importe os pacientes **antes** das anamneses — é o que permite casar as
duas bases.

## O que já funciona

| Tela | O que faz |
|---|---|
| **Início** | O dia do Luca: calls, follow-ups combinados para hoje, cobranças, renovações em aberto, agenda e pacientes sem consulta recente. Cards de taxa de fechamento, recebido no mês contra o anterior, a receber e ativos |
| **Funil** | Duas esteiras. **Leads novos**: chegou no direct → call agendada → follow-up → fechou/perdido. **Renovações**: criadas sozinhas 30 dias antes do fim do plano → a abordar → abordado → follow-up → renovou/não renovou. Fechar a venda cria o contrato e as parcelas. Perder exige motivo, e os motivos viram relatório |
| **Pacientes** | Separado pelo que exige ação: em acompanhamento, renovação chegando, devendo, leads e inativos. A coluna de destaque e o botão de ação mudam com o segmento. Busca por COD, nome ou apelido atravessa a base inteira |
| **Planos e anexos** | Aba na ficha do paciente. O plano que ele monta no outro sistema entra aqui com tipo, data e uma observação do que mudou. Nada é substituído: cada troca vira um anexo novo e o mais recente de cada tipo aparece marcado como **atual**. Dieta, treino, exame, foto e outros. Até 25 MB por arquivo |
| **Ficha de consulta** | O caderno do Luca em tela: COD, data, peso em kg **e** lbs (um calcula o outro), treino, observações e a variação desde a última medição. As refeições são uma lista: ele renomeia, põe horário em cada uma, acrescenta (pré-treino, ceia, o que for) e tira as que não usa. Mostra o objetivo de agora com opção de trocar — o que muda o objetivo do paciente — e a TMB calculada na hora que o peso é digitado |
| **InBody** | Aba na ficha, ligada por paciente. Entrada de até 12 medições (data, hora, peso, massa muscular, gordura em kg e %, gordura visceral e uma observação) e o botão **Apresentar**: os cinco gráficos de evolução em tela cheia por cima de tudo, com cabeçalho, textos explicativos e rodapé — é o que ele vira para o paciente no atendimento presencial. Esc fecha |
| **Conversores** | Fuso horário (escolhendo o paciente ou o fuso), relógio dos oito países que ele atende marcando quem está dormindo, peso, altura e moeda com a cotação do dia |
| **Bloco de notas** | Post-it flutuante em todas as telas. Minimiza, sobrevive a trocar de tela, recarregar e trocar de computador. Só esvazia no **Concluir** |
| **Agenda** | Calendário mensal; dois cliques num dia criam o compromisso; consultas, follow-ups, cobranças e compromissos pessoais |
| **Financeiro** | Filtro de período (hoje, esta semana, este mês, últimos 30 dias, personalizado). Recebido no período comparado ao anterior, entradas, a receber e vencido. Gráficos de entradas por dia ou mês, por forma de pagamento, por plano e por país, mais a tendência dos últimos 18 meses e a tabela dos mesmos números |
| **Calculadora** | TMB e gasto energético total por Harris-Benedict, as mesmas constantes da planilha. Abre da ficha do paciente já preenchida com sexo, idade, altura e o peso da última consulta. Mostra faixas de déficit e superávit. Fatores de atividade editáveis em Configurações |
| **WhatsApp** | Conexão com a Evolution API (QR na tela), modelos de mensagem com variáveis, fila do que vai sair com edição e cancelamento, e histórico. Automáticas saem no fuso do paciente; de um clique saem dos botões do sistema |
| **Planos** | Além do cadastro: contratos ativos, vendidos e recebido nos últimos 12 meses por plano, taxa de renovação e aviso dos planos sem preço |
| **Formulário público** | Página própria em **form.lucaternes.com.br**, em português, inglês e espanhol, escolhidos pela bandeira. As perguntas ficam no banco e são editadas em Configurações — texto, dica, tipo, ordem, opções e se entra ou não no formulário —, nos três idiomas. Todas as respostas são obrigatórias. Quem preenche vira lead no funil, com anamnese anexada, código gerado, peso virando a primeira ficha de consulta, cidade virando fuso horário e conversores kg↔lb e cm↔pés |

## Regras que vieram da planilha

- Códigos de plano preservados: `30D 30T 30DT 30LE 90D 90T 90DT semestral anual personalizado`
- Forma de pagamento define a moeda: `pix asaas infinity` → BRL · `zelle paypal` → USD
- Parcelas vencem a cada 30 dias a partir do início do contrato
- Escrever "pago" não baixa nada: só o lançamento de pagamento abate a parcela
- Moedas aceitas: BRL, USD, GBP, EUR

## Scroll não mexe em data nem hora

Campos de data, hora e número perdem o foco quando a roda do mouse passa
por cima: antes, rolar a página com o cursor sobre a data trocava o valor
sem ele perceber. Teclado e setas continuam funcionando normalmente.

## Cotação

Guardada por data — um pagamento antigo continua valendo pela taxa da
época. O campo é **editável**: se o Zelle ou a Wise converteram com outra
taxa, corrija e o painel bate com o extrato.

### De onde vem

São cinco fontes públicas, sem chave, na fila; vale a primeira que
responder, e o painel diz qual foi:

1. **Banco Central (PTAX)** — a oficial em reais, sem cota. Publica em dia
   útil, em boletins ao longo do dia; a busca pega o último boletim dos
   oito dias anteriores, então feriado e fim de semana não deixam o painel
   sem câmbio
2. **AwesomeAPI** — passou a limitar por cota e responde `429` quando
   estoura, por isso saiu da frente
3. **Frankfurter (BCE)** — dólar, euro, libra, franco, dólar canadense e
   australiano, iene; tem série histórica, mas não publica fim de semana
   nem feriado
4. **ExchangeRate-API** — cobre moedas fora da lista do BCE, como o peso
   argentino
5. **currency-api** — última reserva

A linha acima do campo diz **de que dia** é a cotação. Em dia útil com
boletim publicado ela diz "de hoje"; no sábado diz "de sexta — a mais
recente publicada", em vez de passar o número de sexta como se fosse de
agora.

Vale para a cotação de agora e para a série histórica que a importação usa.
Se nenhuma responder, o painel **não inventa**: o campo fica vazio, com o
aviso de digitar a taxa à mão. Nunca aparece `R$ 0,0000`, que faria toda
conversão dar zero.

Pagamento em moeda estrangeira **sem cotação é recusado** — antes ele
entraria convertido por 1, e US$ 250 viraria R$ 250 no faturamento. Para
conferir se algum pagamento antigo pegou isso, rode
`conferir-cotacao.sql`: lista pagamento em moeda estrangeira com cotação
ausente, zerada ou igual a 1.

Na tela de **Conversores**, a moeda puxa a cotação **de agora**, não a do
fechamento de ontem: é com ela que ele fecha preço na call. A linha de
cima diz de qual fonte veio e, quando a fonte informa, a que horas foi
medida; tem botão de atualizar e se renova sozinha a cada 5 minutos com a
tela aberta. Sem resposta de nenhuma fonte, usa a última conhecida e diz
de que dia é — em vez de mostrar um número velho como se fosse de hoje.
Além de dólar, euro e libra, dá para converter dólar canadense, franco
suíço, dólar australiano, peso argentino e iene.

## Relógios na coluna da esquerda

Abaixo do botão Sair, os mesmos oito lugares da tela de Conversores, dois
níveis por linha: o lugar em cima, a hora embaixo. Ocupam o resto da coluna
e se atualizam sozinhos. Fora da janela de 8h às 21h daquele lugar, a hora
fica cinza com uma lua — é o aviso de que não dá para mandar mensagem agora.
Quando lá já é outro dia, aparece o dia da semana ao lado.

## Unidades e fuso

Ele atende em oito países. Onde houver peso ou altura — cadastro do
paciente, ficha de consulta, calculadora, formulário e a tela de
Conversores — os dois sistemas aparecem lado a lado e um preenche o
outro: kg ↔ lb, cm ↔ pés/polegadas.

O **fuso sai da cidade**. O cadastro tem campo de cidade; digitou, o
sistema procura numa tabela de 656 lugares (todos os estados dos EUA e do
Brasil, as capitais, as cidades grandes e os países onde ele atende) e
grava o fuso certo. É o que resolve o paciente da Califórnia receber
mensagem às 6 da manhã: San Diego vira `America/Los_Angeles`, não
`America/New_York`. Cidade que não está na tabela cai no fuso do país.

## Nada se perde por clique errado

Toda tela de digitação — ficha de consulta, cadastro de paciente, medição do
InBody — pergunta antes de fechar se houver coisa não salva, seja no X, no
Esc, no clique fora ou no Cancelar. Salvar fecha direto, sem pergunta.

A **calculadora abre por cima da ficha**, não no lugar dela: volta e está
tudo como estava. Ela já abre com o peso que ele acabou de digitar e com a
idade da data daquela consulta, e o botão **Usar na ficha** devolve o peso e
o nível de atividade para a ficha.

## Alertas alimentares

Alergia, intolerância, alimento que o paciente não come: fica em **vermelho,
com ícone e texto**, no topo da ficha do paciente e da ficha de consulta —
antes de tudo, não no meio do formulário.

Vem de duas fontes:

- **O formulário.** As perguntas marcadas como alerta em *Configurações →
  Perguntas*; por padrão, a de restrição/alergia/intolerância. Como as
  respostas antigas foram gravadas com o texto da pergunta da época, o
  sistema casa tanto pelo rótulo atual quanto por um padrão de palavras
  (restrição, alergia, intolerância, evitar, lactose, glúten, "não come") —
  as anamneses importadas aparecem do mesmo jeito.
- **O Luca.** O botão *+ alerta alimentar* abre um campo livre, um por
  linha, para o que ele ouve na consulta. Esses vêm primeiro.

Resposta que é "não", "nenhuma" ou "-" não vira alerta.

## As três pesagens da ficha

No alto da ficha de consulta ficam lado a lado o **peso inicial** (a primeira
pesagem registrada, com a data), o **peso da última consulta** e o campo do
**peso de hoje**. Logo abaixo, a diferença em kg e em porcentagem contra as
duas referências:

> ▼ **1,7 kg** 2% desde a última · ▼ **10,9 kg** 11,8% desde o início

Subir e descer têm seta e palavra, não só cor: ganhar peso não é ruim nem bom
por si — quem diz isso é o objetivo. Quando o paciente só tem uma pesagem
anterior, a coluna do meio diz "Também a última" e a linha não repete o
mesmo número duas vezes. Editando uma ficha antiga, "última" é a consulta
anterior **àquela ficha**, não a mais recente de todas.

## TMB e aniversário

A ficha de consulta calcula a TMB assim que o peso é digitado, usando a
idade **na data da ficha**. Como a idade vem da data de nascimento, o
metabolismo muda sozinho quando o paciente faz aniversário — não existe
valor congelado. A fórmula é a mesma da planilha (Harris-Benedict), a TMB
e o gasto total ficam gravados em cada ficha, e a ficha mostra quanto era
na consulta anterior.

A **altura** fica na própria ficha, em cm e em pés/polegadas. Vem do
cadastro, e corrigir ali corrige o cadastro ao salvar — é na consulta que
ele mede. Campo em branco não apaga a altura que já existia.

## O dia do paciente na ficha

Treino e refeições são uma lista só, na ordem do dia. Cada linha tem nome,
**horário** e texto, e se arrasta pelo ⋮⋮ para cima ou para baixo — dá para
pôr o treino entre o café e o almoço, ou ter dois treinos no mesmo dia.
Os botões **+ Treino** e **+ Refeição** ficam fixos no rodapé do modal,
junto com Calculadora, Imprimir, Cancelar e Salvar.

Por baixo, o treino continua indo também para a coluna `treino` (com o
horário na frente), que é o que as fichas antigas e a impressão leem.

## Objetivos

Deixaram de ser uma lista fixa no código. **Configurações → Objetivos**:
cria, renomeia, traduz para inglês e espanhol e tira da lista. Renomear
arrasta os pacientes e as fichas junto. Objetivo em uso não é apagado, é
desativado — some das listas novas sem sumir do histórico.

## InBody

Aba na ficha de cada paciente, desligada por padrão. Ligada, vira a
planilha que ele já preenche: até 12 medições com data, hora, peso, massa
muscular, gordura em kg e em %, gordura visceral e uma observação (o
"Calça Jeans*"). Campo em branco fica em branco no gráfico, não vira zero.

O botão **Apresentar** abre a tela que ele vira para o paciente: os cinco
gráficos em sequência, cada um com o valor de agora, quanto mudou desde a
primeira medição e o texto explicativo ao lado. Cabe inteira em 1366×768
sem rolar. Esc fecha.

Os textos explicativos, o rodapé de contato e o modelo do aparelho ficam
em **Configurações → Textos do InBody**. O plano e o modelo podem ser
trocados por paciente no botão **Cabeçalho**.

## Conversores

Peso, altura, **volume** e moeda, mais o simulador de fuso. O de volume faz
litro, mililitro, onça líquida e copo americano — qualquer campo preenche os
outros três (1 fl oz = 29,5735 ml, 1 cup = 8 fl oz), que é o que ele precisa
para montar dieta de paciente nos EUA.

## Impressão do InBody

Na apresentação em tela cheia, o botão **Salvar em PDF** abre a impressão
com a folha deitada em A4, sem a animação e sem os botões — é só escolher
*Salvar como PDF* no diálogo. Os valores não saem embaçados mesmo com o
olho ligado.

## O dia dele numa lista só

Call de venda e compromisso da agenda são coisas diferentes no banco — uma
vem do funil, a outra da agenda — mas o dia do Luca é um só. No Início elas
aparecem juntas:

- **Hoje — calls e compromissos**: tudo que é de hoje (e o que ficou
  atrasado), em ordem de hora, com uma etiqueta dizendo o que é cada linha:
  *Call de venda*, *Consulta*, *Follow-up*, *Cobrança* ou *Pessoal*.
- **Próximos 7 dias**: o resto, sem repetir o que já está acima.

Cada linha da agenda tem **Abrir** (o compromisso) e **Ficha** (o paciente),
e mostra o Instagram dele quando houver — é o que o Luca usa para lembrar de
quem se trata antes de entrar na call. O contador vermelho do menu conta os
compromissos de hoje junto com as calls e as cobranças.

## Lembrete de compromisso

Uma hora antes de cada compromisso marcado, a tela mostra um aviso com som:
quanto falta, o que é, o paciente, o local, a observação e o Instagram dele.
O aviso **não fecha sozinho** — nem no Esc, nem clicando fora. Ele sai com
**Ciente**, ou com **Lembrar em 15 min** / **Lembrar em 30 min**. Há ainda
um atalho para abrir a ficha do paciente, que esconde o aviso por 10 minutos
e o traz de volta se a hora ainda não chegou.

O som é gerado na hora, sem arquivo: três toques curtos, repetidos a cada 20
segundos até ele dar ciente. Se o navegador bloquear áudio, o aviso aparece
do mesmo jeito.

O que foi avisado fica guardado **no navegador daquele computador**. Dar
ciente no notebook não cala o aviso no desktop — e isso é de propósito: ele
pode estar atendendo em outro lugar.

## Tarefas

Caixa flutuante no canto, presente em todas as telas. Cada linha é uma
tarefa com dia e hora opcionais; o check risca e tira da lista, e o que
foi concluído fica guardado no bloco "Concluídas" até ele mandar apagar.
O cabeçalho avisa quantas estão abertas e quantas são para hoje, e o que
venceu aparece em vermelho.

Cada tarefa se arrasta pelo ⋮⋮ para cima ou para baixo, e a ordem fica
salva no servidor — vale em qualquer computador. A ordem é dele: a lista
não se reorganiza sozinha pela data, senão arrastar não grudaria. O botão
**↕ Ordenar por data** renumera tudo pela agenda (vencida primeiro, sem data
no fim) quando ele quiser essa ordem de volta, e a partir daí ele arrasta
de novo. Concluída não se arrasta.

A caixa toda se arrasta pelo cabeçalho, sem sair da janela, e a posição fica
lembrada no navegador. Minimiza com um clique no cabeçalho. Tudo é salvo no
servidor: sobrevive a recarregar e a trocar de computador. Quem já usava
o bloco de notas antigo não perde nada — cada linha vira uma tarefa na
primeira vez que a tela abre.

## Filtro por mês de entrada

Na tela de Pacientes, o filtro **Entrada** lista os meses em que entraram
pacientes, com a contagem de cada um, e tem a opção **Recentes (últimos
60 dias)**. Entrada é o início do primeiro contrato; quem nunca fechou
conta pela data de cadastro. Esse filtro atravessa os segmentos — "quem
entrou em agosto" é uma pergunta sobre a base inteira — e a coluna de
destaque passa a mostrar a data de entrada.

## Vendeu numa call: o pré-cadastro

O botão **Vendeu! Pré-cadastro**, no topo do Início, é para ser preenchido
durante a conversa, enquanto o cliente ainda está na linha. Pede o
essencial — quem é, WhatsApp, cidade — e, principalmente, **o plano e a
forma de pagamento que acabaram de ser fechados**.

**O único campo obrigatório é o plano.** Na call o plano fecha antes de o
nome completo aparecer. Sem nome, o paciente entra como *Sem nome · COD
123* e o nome de verdade chega sozinho quando ele responder o formulário —
o rótulo é substituído, não duplicado. Se só o apelido for preenchido, é
ele que vira o nome.

Ao salvar, num clique só:

- o paciente entra como **ativo** (se já era lead, aproveita a ficha, não
  duplica);
- o **contrato é criado** com o plano, o valor, a moeda e as parcelas;
- a negociação que estava aberta no funil **fecha** apontando para esse
  contrato;
- sai o **link do formulário**, já preso a esse paciente, com botão de
  copiar e de mandar no WhatsApp.

Escolher o plano preenche o valor sozinho; escolher Zelle ou PayPal troca
a moeda para dólar e o valor acompanha. Se o plano não tiver preço na
moeda escolhida, o campo avisa em vez de ficar em branco. Valor zerado
pede confirmação — sem valor não nasce cobrança nenhuma.

**O plano não aparece no formulário do paciente.** Quem chega por esse
link não vê lista de planos nem o nome de nenhum outro: o que foi vendido
fica com o Luca. O `migrate-08.sql` desliga essa pergunta; se um dia ele
quiser oferecê-la a lead frio, é só reativar em *Configurações →
Perguntas*.

O mesmo botão está dentro do modal de agendamento da agenda: a call
terminou em venda, ele clica em **Vendeu!** ali mesmo e o pré-cadastro já
abre preenchido — com o paciente do compromisso, ou, se não houver um
escolhido, com o nome tirado do título (sem o "Call -" na frente) e a
observação do agendamento como observação da venda.

No Início há o bloco **Vendeu e falta a ficha**: quem pagou e ainda não
respondeu o formulário, com o tempo desde o fechamento e o botão de mandar
o link de novo — é o mesmo link, continua valendo.

## Agenda

Ao escolher a data no modal de compromisso, o **dia da semana** aparece
logo abaixo do campo — "Quinta-feira", "Terça-feira · hoje", "Sábado". Data
já passada sai em vermelho dizendo "já passou". Ele marca pensando em
"quinta de manhã", não em "15/10".

Cabeçalho dos dias da semana e as células do mês são **uma grade só**. Eram
duas grades irmãs com as mesmas colunas, e bastava um compromisso de título
comprido esticar uma coluna para o "QUI" parar em cima de quarta: as
colunas usavam `1fr`, que cresce com o conteúdo. Agora é
`minmax(0,1fr)` numa grade única — não há duas coisas para manter em sincronia.

Junto disso: o cabeçalho gruda no topo ao rolar, o dia da semana de hoje
fica em dourado, os dias de outro mês viram células fantasma (a semana se lê
inteira, sem buraco), sábado e domingo têm fundo levemente diferente e há um
botão **Hoje** para voltar ao mês atual.

Quando o título do compromisso já contém o nome do paciente, o nome não é
repetido ao lado — em coluna de 150px isso cortava os dois. No celular a
grade vira uma coluna, cada dia mostra a própria sigla e os títulos quebram
em linha em vez de cortar.

## Plano favorito

Estrela antes do nome de cada plano. Vazada é normal, cheia e amarela é
favorito. Favorito **sobe para o topo da lista** em todo lugar que lista
planos, e o botão *★ Só favoritos* esconde o resto. O clique salva na hora,
sem recarregar a tela, e editar o cadastro do plano não apaga a estrela.

## Calorias da dieta e saldo calórico

O campo **Calorias da dieta** fica na ficha de consulta e na visão geral do
paciente — nos dois lugares ele edita, e o que ele digitar num aparece no
outro. Preenchido na consulta, atualiza também o cadastro, do mesmo jeito
que o objetivo.

Ao lado dele, o **saldo calórico**: a dieta menos o gasto energético total,
com a porcentagem sobre o gasto.

> Gasto 2.000 kcal/dia · dieta 1.400 kcal/dia
> → **▼ 600 kcal de déficit · 30% abaixo do gasto**

Acima do gasto é superávit (▲), igual é manutenção. A tela mostra o fato e
não julga: déficit não é bom nem ruim por si — quem diz isso é o objetivo
do paciente. Por isso cada caso tem seta e palavra, não só cor.

Na visão geral do paciente, TMB e gasto vêm da última ficha de consulta com
peso e altura; o campo de calorias salva ali mesmo, sem precisar abrir uma
consulta.

## Os números da tela, por pessoa

Os cards de Início e de Financeiro — recebido, a receber, vencido,
entradas, ativos, fechamento — abrem ao clique e mostram **quem compõe
aquele número**: nome, data, valor, atalho para a ficha e, quando é
parcela em aberto, o botão de receber ali mesmo.

## O olho

O botão **Ocultar valores**, no menu da esquerda, embaça faturamento,
valores e totais da tela inteira. É para o atendimento presencial, quando
o paciente enxerga o monitor. As contagens continuam à mostra — número de
parcelas não é faturamento. A escolha fica lembrada no navegador, e na
impressão os valores saem normais.

## Ordenar e achar paciente

Na tela de Pacientes, o seletor **Ordenar por** troca entre nome (A→Z e
Z→A), data de entrada e COD, nos dois sentidos. O COD é comparado como
número: o 7 vem antes do 70, não depois.

Onde se escolhe um paciente — hoje no compromisso da agenda — o campo é de
digitar, não lista suspensa: procura por **COD, nome ou apelido**, em
qualquer pedaço da palavra e sem precisar de acento, com as setas e o
Enter funcionando. COD exato vem primeiro.

## Atualizar um banco que já existe

No console do D1, na ordem:

1. `migrate-01.sql` — tabelas do funil
2. `migrate-02.sql` — sexo e altura do paciente, fatores de atividade
3. `migrate-03.sql` — WhatsApp: modelos, fila e fuso do paciente
4. `migrate-04.sql` — textos do formulário público
5. `migrate-05.sql` — anexos da ficha do paciente (exige o R2 do passo 5
   da instalação)
6. `migrate-06.sql` — objetivos, perguntas do formulário em 3 idiomas,
   cidade e fuso do paciente, refeições e TMB na ficha, InBody e o
   endereço do formulário. É o maior: 656 cidades viram fuso horário
7. `migrate-07.sql` — lista de tarefas (substitui o bloco de notas)
8. `migrate-08.sql` — tira a escolha de plano do formulário do paciente
   (um comando só)
9. `migrate-09.sql` — calorias da dieta na ficha e no cadastro (dois
   comandos)
10. `migrate-10.sql` — alertas alimentares e favorito do plano (quatro
   comandos)
11. `migrate-11.sql` — peso inicial e data de início do paciente, desconto
   do app no contrato, liberação do formulário novo, e o rastro de quem
   foi unido a quem (`cods_antigos`, `nomes_antigos`, `uniao_log`).
   Nove comandos, um por linha
12. `migrate-12.sql` — desconto do app no pagamento. Um comando

Se estiver em dúvida sobre quais já rodaram, o próprio sistema diz: ao
entrar no painel aparece uma faixa amarela no topo nomeando as migrações
que faltam, e o botão **O que falta** mostra tabela por tabela e campo por
campo — além de avisar se o R2 ainda não está ligado. Enquanto falta
migração, o CRM continua abrindo: o que depende dela fica de fora, em vez
de derrubar a tela.

Instalação nova não precisa de nenhum: o `schema.sql` já vem completo.

## Credenciais da Evolution

Ficam em **variáveis de ambiente do Pages**, não no banco. Cloudflare →
projeto Pages → Settings → Variables and Secrets → Production, cada uma
marcada como **Secret**:

| Variável | O que é |
|---|---|
| `EVOLUTION_URL` | endereço do servidor, sem barra no fim |
| `EVOLUTION_APIKEY` | a apikey |
| `EVOLUTION_INSTANCIA` | nome da instância |
| `CRON_TOKEN` | senha do disparador (invente uma frase longa) |

Variável só passa a valer no **deploy seguinte**. O que estiver em variável
manda; os campos da tela ficam bloqueados e o banco vira só reserva para
quem ainda não migrou.

## Disparador do WhatsApp

O Pages não tem agendador. Para as mensagens automáticas saírem:

1. Tela **WhatsApp → Conexão e automações**: confira que a Evolution
   aparece vindo das variáveis, ligue o envio automático e copie o
   **token do disparador**
2. Cloudflare → Workers → Create → cole o conteúdo de `worker-cron/index.js`
3. Troque `CRM` pela URL do Pages e `TOKEN` pelo token copiado
4. No Worker: Settings → Triggers → Cron Triggers → `*/15 * * * *`

Abrir a URL do Worker no navegador roda na hora, serve para testar.

Regras de horário: a mensagem sai no fuso do paciente (mapa editável na
tela), respeitando a janela configurada. Se o horário já passou há menos de
3 horas, sai no ciclo seguinte; passou de 3 horas, o evento perdeu a hora e
não envia — ninguém recebe "bom dia" às 19h.

## Formulário público

### O endereço

O formulário tem domínio próprio: **form.lucaternes.com.br**.

1. Cloudflare → projeto Pages → **Custom domains** → *Set up a domain* →
   `form.lucaternes.com.br`
2. Em **Configurações → Endereço do formulário**, deixe o mesmo endereço.
   É ele que entra nos links que o CRM gera e nas mensagens de WhatsApp.

Quem abrir `form.lucaternes.com.br` cai direto no formulário, sem `/form`
na URL — o `functions/_middleware.js` cuida disso. O painel continua só no
domínio do CRM.

### Os três idiomas

Português, inglês e espanhol, pelas bandeiras no topo. A página abre no
idioma do navegador de quem recebeu o link. **Todas as perguntas são
obrigatórias** — ninguém envia pela metade.

### As perguntas

Ficam no banco, não no código. **Configurações → Perguntas do formulário**:
cada pergunta tem texto, dica, tipo, ordem, opções (quando é escolha única)
e as chaves "obrigatória" e "no formulário". Edita-se um idioma de cada vez
pela bandeira; sem tradução, o paciente vê o português. Nome, e-mail,
telefone e país sustentam o cadastro e não podem ser apagados — só
reescritos.

### O link único é a porta de entrada

Botão **Link do formulário**, na tela inicial. O link é **fixo e serve para
qualquer pessoa** — não tem token. Quem preencher entra como cadastro novo,
**com o nome que ela mesma escreveu**, e aparece em "Formulário novo"
esperando o ok.

Do que ela preenche, já nascem no cadastro o **peso inicial**, a **data de
início do processo** e a primeira ficha de consulta com aquele peso. A
alergia aparece na faixa vermelha direto da resposta — não é copiada para o
campo da ficha, para não existir em dois lugares.

A lista de planos aparece **só pelo nome, sem preço**: o valor é combinado na
call, e preço em página pública só rende comparação. O preço nem sai no
payload de `/publico/config`.

A mensagem de envio fica em **Configurações → Listas e textos → Mensagem ao
mandar o formulário**, com `{link}` onde o link entra. No modal ainda dá para
editar o texto antes de mandar.

### O pré-cadastro saiu

Antes a entrada era o **pré-cadastro da venda**: o Luca registrava na call com
um rótulo provisório ("Keke - Amiga Gessy"), e esse rótulo acabava virando o
nome na ficha — ele não sabia mais quem era a pessoa, e rendia cadastro
repetido. Agora a ordem é a inversa: **a pessoa preenche, o cadastro nasce
dela, e a venda é registrada depois no contrato**, dentro da ficha, quando já
se sabe com quem se está falando.

Na agenda, o botão **Vendeu!** de um compromisso leva direto ao contrato do
paciente. Sem paciente ligado ao compromisso, ele abre o link do formulário,
que é o passo que falta.

### Mandar para quem já tem ficha

Na ficha do paciente, botão **Mandar anamnese**. Gera um link com token
daquele paciente: a resposta cai na ficha dele, sem criar cadastro novo nem
abrir negociação no funil. Serve para quem já é paciente e ainda não
respondeu. O token vale até ser respondido. O
modelo de WhatsApp `anamnese_link` usa a variável `{link_anamnese}`.

Quem preenche entra como **lead** no funil, etapa "chegou no direct", com
origem "Formulário". O código do paciente é gerado na sequência do maior
número já existente. Se a pessoa já estiver na base (mesmo e-mail ou mesmo
nome), a ficha é reaproveitada e a anamnese nova entra ao lado da antiga —
sem paciente duplicado e sem segunda negociação aberta.

Título, texto de abertura e mensagem de agradecimento saem de
Configurações. São em português: em inglês a página usa os textos padrão.

## Calculadora: o que "Salvar no cadastro" salva

**Sexo, altura, calorias da dieta e o peso.** O peso vira **peso inicial** só
quando o cadastro ainda não tem um — peso inicial é o ponto zero do processo,
não a pesagem de hoje; essa é ficha de consulta. Junto vai a data de início,
se ainda estiver vazia. O aviso que aparece diz nominalmente o que foi salvo,
e a linha de cima da calculadora se atualiza na hora: deixa de dizer "sem peso
registrado".

A calculadora também aceita o peso inicial do cadastro como peso de partida.
Paciente recém-cadastrado não tem ficha de consulta nenhuma, e antes disso o
TMB não saía de jeito nenhum.

Quando falta dado para o gasto energético, a ficha **diz o que falta e onde**
("Falta peso no cadastro para calcular o gasto") em vez de mandar montar uma
ficha de consulta que não é o caminho mais curto.

## Aviso de plano sem preço

O catálogo de planos veio da planilha sem valor e com 30 dias chutados. Com
isso o **faturamento previsto** e o **aviso de renovação** saem errados, e só
o Luca sabe os números certos. Enquanto ficar assim, o **Início** mostra um
cartão âmbar no topo dizendo quantos planos estão sem preço, quantos estão com
a duração provisória de 30 dias e quantos contratos dependem disso, com um
botão que leva direto para a tela de planos. Preenchido, o aviso desaparece
sozinho — não tem nada para marcar como lido.

## Importar as anamneses antigas

Configurações → **Importar dados** → tipo **Anamneses (formulário)** → o
arquivo `.json`. Arquivo grande vai em blocos automaticamente.

Cada linha pode trazer `paciente_id`, e é o caminho mais seguro: nome de
paciente muda (apelido de venda vira nome real) e o mesmo COD existe nos dois
formulários. Sem ele, o import ainda tenta por `paciente_nome`, depois por
nome e COD.

Do que a resposta traz, o import **só preenche o que está vazio** na ficha —
e-mail, telefone, Instagram, nascimento, CPF, profissão, endereço, objetivo,
altura, **peso inicial** e **data de início**. O que o Luca digitou vale mais
e não é sobrescrito. O peso da resposta também vira a primeira ficha de
consulta, para a evolução começar do dia zero — mas só se o paciente ainda
não tiver nenhuma consulta.

Importar o mesmo arquivo duas vezes não duplica nada: mesma origem, mesma data
e mesmo paciente é a mesma resposta, e o resultado diz quantas foram puladas.
Anamnese importada entra já liberada, então não aparece no cartão de
"Formulário novo" — aquele cartão é para quem respondeu agora.

## Financeiro: lançar, corrigir e apagar

Ao receber, além do valor e da data há **desconto do app**: ele abate a parcela
para ela fechar, mas **não entra como recebido** — faturamento é o que caiu na
conta, o resto é desconto. Ao lado, o sistema diz na hora se a parcela
**fecha** ou quanto ainda falta.

Na aba Financeiro da ficha, cada pagamento lançado aparece com **Editar**:
abre em modo de correção com a data, o valor, a forma e a cotação gravadas —
porque ele lança no dia e descobre o erro depois. Dentro da correção há
**Excluir**. No modal de entradas do período, cada linha tem **Editar** e
**Excluir** também.

A parcela é **recalculada a partir dos pagamentos que sobraram**, nunca por
diferença em cima do que estava gravado: editar e apagar mexem no meio da
conta, e corrigir por diferença acumula centavo até a parcela mentir sobre
estar quitada.

## Zerar o financeiro

Configurações → **Zerar o financeiro**. Apaga **contratos, parcelas e
pagamentos** de todos os pacientes, para lançar tudo na mão a partir do zero.
**Não apaga** paciente, consulta, anamnese, plano nem agenda — histórico
clínico não tem nada a ver com acerto de caixa.

Pede a palavra **ZERAR** digitada, e o servidor confere de novo. Não tem
desfazer: **baixe o backup antes**, no botão logo acima.

## Agenda: cores, tipos e a conferência do que saiu

Uma cor por situação, fundo forte e letra clara:

| Situação | Cor |
|---|---|
| Atendimento agendado | cinza |
| Realizado, sem pendências | verde |
| Pendente enviar o plano alimentar | laranja |
| Pendente enviar o treino | azul |
| Pendente enviar o plano e o treino | roxo |
| Cancelado | vermelho |

Antes o fundo era suave com a letra colorida e, batendo o olho no dia, as
situações se pareciam. E faltava a situação das **duas pendências juntas**: ele
tinha que escolher uma e a outra sumia.

Marcar um compromisso como **realizado** passa por uma conferência do que de
fato saiu — plano alimentar e treino, cada um com seu visto. O que ficar
desmarcado vira a pendência com a cor dela, e o compromisso continua
aparecendo. A caixa mostra na hora como vai ficar. Entregar é dieta **e**
treino, e o treino era o pedaço que ficava para trás: com a agenda verde, não
sobrava aviso.

Os **tipos de compromisso** saem de Configurações → Listas e textos, um por
linha no formato `chave:Rótulo`. Já vem **Google Meu Negócio (GMN)**, que é a
outra empresa do Luca, e ele cria os que quiser. Tipo gravado que saiu da lista
continua aparecendo na ficha daquele compromisso, em vez de o navegador trocar
calado pelo primeiro da lista.

## Quando salva, ele vê

A ficha de consulta confirma o salvamento com um **aviso verde que toma a
tela**, com o nome do paciente e a data, em vez do aviso pequeno no rodapé.
Some sozinho em dois segundos, ou no clique. Já houve ficha que ele achou que
tinha salvado e não tinha — para o que custa uma call inteira, vale ocupar a
tela.

## Resposta negativa não é alergia

"Nenhum", "Não tenho", "Sem restrições", "Nenhuma restrição ou alergia" — a
pessoa dizendo que **não** tem restrição virava alerta vermelho na ficha, como
se fosse alergia. Comparar com uma lista de textos exatos não resolvia: cada um
escreve de um jeito.

O teste é outro: tira as palavras de negação e as do próprio enunciado da
pergunta; se não sobrar nada, não há informação ali. **"Não gosto de ervilha"
sobra "gosto ervilha" e continua sendo alerta**, que é o certo.

## Busca com número é busca de COD

Procurar só dígitos busca **apenas no COD** (e no COD antigo de quem foi
unido). Antes "51" trazia o COD 51 junto de "Rosana 51 anos" e "Viviane - 51
anos", porque o número está no nome. Busca com letras continua pegando nome,
apelido e COD.

## Plano favorito primeiro

No contrato, os planos marcados como favoritos aparecem **num grupo próprio, no
topo da lista**; o resto fica embaixo, em "Demais planos". São 39 planos no
catálogo e ele vende meia dúzia.

## Zelle é o padrão

Ao registrar pagamento, a forma já vem **zelle** — a maior parte do que ele
recebe é em dólar. Quando a cobrança é em **real**, vem **pix**. Corrigindo um
pagamento, vale o que estava gravado.

## Início: cada bloco recolhe

Cada bloco da tela inicial tem uma **setinha no título**: clicou, recolhe, e
**fica recolhido na próxima vez que ele abrir**. Com cobrança, agenda,
follow-up, renovação e aniversário na mesma página, o que não importa num dia
empurra o resto para o fim da rolagem.

Os aniversários trazem o **dia da semana** ("3ª feira") além da data.

## A cidade abre quem está no fuso

Na tira do topo da ficha, **a cidade e a hora são um alvo só**: clicou, abre a
lista de **pacientes ativos** daquele fuso, com cidade e situação. Serve para
agrupar as calls do dia. Encerrado fica de fora — a lista é para decidir a quem
falar agora.

## Aniversários da semana

Na tela inicial, no mesmo formato de "Renovações em aberto": quem faz
aniversário nos próximos 7 dias, com quantos anos vai fazer e em quantos dias.
O botão de WhatsApp **abre a mensagem para conferir antes de mandar** — nada
sai sozinho, porque parabéns automático se reconhece de longe.

O texto padrão fica em Configurações → Listas e textos → **Mensagem de
aniversário**, com `{nome}` para o primeiro nome (ou o apelido, quando tem).

## Funil: as datas sempre editáveis

A data da call e a data para retomar **ficam sempre à vista**. Antes cada uma
só aparecia na etapa dela, e corrigir a data de um lead que já havia mudado de
etapa era impossível: o campo existia e estava escondido. O que a etapa define
é qual delas o sistema **exige**, não qual ele pode editar — e a dica embaixo
diz qual é.

## Busca só pelo que ele usa

A busca de paciente procura em **COD, nome e apelido**, mais o nome e o COD
antigos de quem foi unido. E-mail e telefone saíram: buscar "51" trazia meia
base pelo DDD. O **COD casa pelo começo**, não no meio — procurar 27 não
devolve mais 127 junto.

## Cidade repetida e quem está em cada fuso

Manchester é na Inglaterra e em New Hampshire; Córdoba é na Argentina e na
Espanha. Antes o sistema pegava a primeira que achava e o paciente recebia
mensagem no fuso errado, calado. Agora, quando a cidade existe em mais de um
fuso, o cadastro **mostra as opções com a hora de cada uma** e ele escolhe.

Na tira do topo da ficha, **a hora é clicável**: abre quem mais está naquele
fuso, com a cidade e a situação de cada um. Serve para agrupar as calls do dia.

## Excluir paciente

Na ficha, **Excluir paciente**. Apaga o paciente e tudo dele — consulta,
anamnese, contrato, parcela, pagamento, anexo — e a tela lista o que vai embora
antes. Pede o **nome digitado exatamente como está na ficha**, e o servidor
confere de novo; não tem desfazer.

A mesma tela oferece **Unificar em vez disso**, porque para a mesma pessoa em
dois cadastros unir é melhor: junta o histórico e a busca continua achando pelo
nome e pelo COD antigos.

## Peso sempre nas duas unidades, idade sempre à vista

Toda vez que o sistema escreve um peso, escreve **kg e lb**: peso inicial,
evolução, diferença entre pesagens, as três caixas da ficha de consulta. Metade
dos pacientes mora nos EUA e o plano do WebDiet vai em libra — converter na
mão era passo fixo.

No topo da ficha do paciente e da ficha de consulta tem uma **tira** com o que
ele olha antes de falar: **idade**, altura em cm e em pés/polegadas, peso nas
duas unidades e **a hora de onde a pessoa mora**. O que falta no cadastro
aparece em vermelho ali mesmo ("sem nascimento"), em vez de sumir.

## Evolução do peso, pesagem por pesagem

Na visão geral, uma tabela com **cada pesagem, a data, quanto mexeu desde a
anterior e quanto mexeu desde o início** — em kg e lb, verde quando baixou e
âmbar quando subiu. A lista começa pelo **peso inicial do cadastro**, que é de
onde a pessoa partiu de verdade. Com menos de duas pesagens a tabela não
aparece: não há o que comparar.

## O peso inicial do cadastro vale na consulta

A caixa "Peso inicial" da ficha de consulta olhava só as consultas anteriores.
Na primeira consulta ela ficava vazia justamente quando mais importa — e o
peso inicial estava no cadastro, informado pela própria pessoa no formulário.
Agora ela **cai no cadastro** quando não há pesagem anterior, e diz
"do cadastro" para ele saber de onde veio.

## O campo desce sozinho

As caixas de texto da ficha de consulta **crescem conforme ele escreve**. Antes
sobrava arrastar o risquinho do canto a cada bloco, no meio da call.

## Conferida de alergia antes de salvar o plano

O plano sai desta tela para o WebDiet e vai para a mão do paciente: mandar um
alimento que ele não come é o erro mais caro daqui. Ao salvar a ficha de um
paciente **com alerta alimentar**, o sistema procura cada alerta dentro do que
foi montado e mostra o resultado — *achei "lactose" no plano* ou *não achei* —
e só libera o salvar depois do visto.

A busca ignora acento e palavra genérica ("sem", "não", "derivados"), e pode
acusar coincidência: o alimento às vezes aparece porque está escrito "sem
lactose". O ponto não é julgar, é ele olhar antes de mandar. **Voltar e
corrigir** devolve a ficha do jeito que estava, sem salvar.

## Alergia aparece uma vez só

A mesma alergia costumava sair em duplicado: a importação copiou a resposta do
formulário para o campo da ficha, e a faixa somava as duas fontes. Agora a
faixa **descarta o texto repetido** (ignorando acento e pontuação) e mantém a
versão do Luca, que é a que ele consegue editar.

Na faixa vermelha, **cada alergia é clicável** e abre o campo já com o cursor
naquela linha; o **+ incluir** acrescenta outra sem sair da ficha. Clicar numa
alergia que veio do formulário copia o texto para o campo do Luca — a resposta
do paciente nunca é alterada.

## Formulário novo espera o ok

Toda anamnese respondida entra como **esperando liberação**, inclusive a de
link com token. Na tela inicial, acima de tudo, aparece um cartão de borda
dourada **Formulário novo** com quem respondeu, quando, e três caminhos:
**Ver respostas** abre a ficha, **Liberar** solta a anamnese no fluxo normal, e
**Montar plano** libera e abre a ficha de consulta de uma vez — quem respondeu
o formulário é justamente quem está esperando plano. Enquanto
não é liberada ela já está na ficha e já pode ser lida — o que o ok muda é
o destaque: cartão liberado sai da tela inicial.

O nome do pré-cadastro não atropela mais o nome real. Quem foi cadastrado na
venda com um apelido ("Jo da call", "Isa 1") recebe o nome que a própria
pessoa escreveu no formulário, e o nome antigo desce para o campo apelido,
para a busca continuar achando. Nome que já era de gente (não um provisório)
só é trocado se a resposta veio pelo link com token daquele paciente.

## Ficha de consulta: não se perde call

Clicar fora da ficha de consulta não fecha mais nada. A saída é por
**Cancelar** ou **Salvar**, de propósito: o aviso do navegador é fácil de
aceitar sem ler e já custou registro de call inteira.

A linha de nome e alergia fica **colada no topo** enquanto a ficha rola, para
a alergia não sair de vista no meio do plano.

Ao lado de cada título (treino, café da manhã, ceia…) tem uma **bolinha**:
clicada, fica verde e fica gravada. É o "já atualizei isso no WebDiet", sem
precisar de anotação à parte. Clicar na bolinha não redesenha a tela, então
não atrapalha o que está sendo escrito.

## TMB e GET

Aparecem em três lugares, com a mesma conta (Harris-Benedict):

- no cadastro, enquanto você digita — muda sozinho ao mexer em sexo,
  nascimento, altura ou peso
- na ficha do paciente, com o peso mais recente
- na ficha de consulta, com o peso do dia

O fator de atividade usa a **tabela do sexo do paciente** — a tabela do
homem e a da mulher têm fatores diferentes, e antes o homem caía em
sedentário. Cadastro sem sexo preenchido mostra aviso vermelho em vez de
chutar: sem sexo não existe TMB. Se a ficha tiver um fator gravado que não
está na tabela atual, ele aparece como "Gravado nesta ficha" em vez de
desaparecer na hora de salvar.

## Peso inicial e começo do processo

No cadastro, **peso inicial** (kg ou lb, os dois convertem) e **data de
início do processo**. A ficha mostra os dois numa linha, ao lado das
pesagens — é o ponto zero da evolução, que antes só existia se houvesse
consulta.

## Alergias

Dá para escrever no momento do cadastro e dá para editar depois, pelo mesmo
campo. Salvando o cadastro a partir da ficha, o sistema **volta para a
ficha** em vez de jogar na lista — ajuste de alergia no meio da consulta não
custa mais a navegação de volta.

Objetivo nunca mais é apagado ao salvar: valores que o paciente já tinha
aparecem primeiro na lista, inclusive os que não estão no catálogo.

## Desconto do app no contrato

No contrato, **desconto (app)**. Logo abaixo o sistema mostra o **valor
líquido** e quanto fica cada parcela — e é esse líquido que gera as
parcelas, não o valor de tabela. Serve para o que a plataforma retém sem
mexer no preço anunciado.

## Situação do compromisso

Na agenda, cinco situações, cada uma com sua cor: **Marcado** (âmbar),
**Pendente montar o treino** (verde), **Pendente enviar o plano** (azul),
**Realizado** (verde) e **Cancelado** (vermelho).

## Incluir pergunta sem rolar até o fim

No pé da tela de perguntas há um quadro **colado no rodapé**: escolhe o bloco
e clica em **+ Incluir pergunta**. A ideia de pergunta nova vem lendo as
outras, e ter que rolar até o fim do bloco fazia a ideia passar. O botão
"+ Pergunta neste bloco" continua no fim de cada bloco, para quando a posição
importa.

## Perguntas do formulário: arrastar

As perguntas se movem **arrastando pelo risquinho** do canto. Sem flechas:
antes cada clique para cima redesenhava a lista e era preciso recomeçar.
Pode incluir pergunta nova, editar e apagar as existentes. A renumeração
mexe só no bloco arrastado, dentro da faixa de posições que ele já ocupava,
então os outros idiomas não saem de ordem.

## Anamnese pronta para o WebDiet

O bloco da anamnese na ficha mostra **idade, peso (kg e lb) e altura (cm e
pés/polegadas)** já convertidos, para cadastrar no WebDiet sem contas à
parte. Data de nascimento sai em dia/mês/ano — não mais `AAAA-Mês-dia`. E
tem **"Formulário enviado em"**, para saber de quando é aquele peso.

## Unificar cadastros

Configurações → **Unificar cadastros**. O sistema procura repetição por CPF,
e-mail, telefone e por COD **dentro do mesmo país** — o mesmo COD existe nos
dois formulários (BR e US) e são pessoas diferentes.

**Nada vem marcado.** A base tem mãe e filha dividindo CPF, telefone e
e-mail, e tem o mesmo COD em formulários diferentes: a decisão é de quem
olha. Grupos com aviso ("pode ser pessoas diferentes") sobem para o topo, e
**Marcar os sem aviso** deixa justamente esses de fora. **Conferir campos**
mostra o que vai se mover (consultas, anamneses, contratos, anexos…) e, nos
campos em que os cadastros divergem, qual valor fica.

O que foi unido fica rastreado: `uniao_log` guarda lote, quem absorveu quem
e o que se moveu; o cadastro que sobrou guarda `nomes_antigos` e
`cods_antigos`, e **a busca acha pelo nome e pelo COD antigos** — quem
procurar "Isa 1" continua achando a Isabella. A ficha mostra "Cadastros
unidos neste".

## Backup

Configurações → **Baixar backup**. Gera um arquivo `.json` com as 24 tabelas
do banco e a data de geração. **Senha e token de sessão não saem no
backup** — o arquivo é montado no navegador, a partir da resposta
autenticada da API, e não existe endereço público de backup.

## Lançar o financeiro que já foi recebido

No **Novo contrato** tem **"Já recebi este valor"**. Marcando, o contrato
nasce com as parcelas pagas e os recebimentos lançados — não precisa abrir o
contrato, abrir cada parcela e registrar o recebimento uma por uma.

A data do recebimento vem do **início do processo**, não de hoje, e é ela que
define a cotação: US$ 300 de março entram pelo dólar de março. Mudando o
início, o recebimento acompanha.

Parcelado, aparecem as duas opções: **tudo na data informada** ou **cada
parcela no próprio vencimento** — a segunda é a que mantém o faturamento de
cada mês no mês certo.

Quando não há cotação daquele dia para a moeda do contrato, aquela parcela
**não** entra paga (entraria 1:1 e sujaria o painel); ela fica aberta para
lançar à mão. O aviso verde diz quantas entraram.

## Receber parcela antiga

O **Receber** de uma parcela vencida abre a data **no vencimento**, não em
hoje, e busca a cotação daquele dia. Vencimento no futuro é adiantamento: aí
abre em hoje. Trocando a data na janela, a cotação é buscada de novo para o
novo dia.

## Alertas alimentares: dispensar

Cada alerta na faixa vermelha tem um **×**. O que veio do formulário se refazia
a cada abertura da ficha — apagar o texto não resolvia, ele voltava. Dispensar
guarda a decisão no cadastro (`alertas_ocultos`) e o alerta some sem mexer na
resposta que o paciente deu. O aviso verde traz **desfazer** por alguns
segundos.

"Não", "Nenhuma", "Sem restrições" **não viram alerta** — nem vindos do
formulário nem do campo que o Luca edita, onde a importação os despejou.

## Faturamento ano a ano

Financeiro → tabela **ano a ano**, abaixo do gráfico do período. Uma linha por
ano, doze colunas. A seta de cada mês compara com **o mesmo mês do ano
anterior**, que é a comparação que faz sentido num negócio com sazonalidade. O
ano corrente aparece como *parcial*, e o rodapé compara os dois anos **até o
mês que já fechou** — comparar ano cheio contra ano pela metade dá queda que
não existe.

## Parcela: ajustar e excluir

O paciente troca de plano antes de pagar, ou desiste. Cada parcela tem
**Ajustar** (valor, vencimento, moeda) e **Excluir**. Apagando, as outras são
renumeradas. Parcela com recebimento lançado só sai com confirmação — esse
dinheiro sai do faturamento junto. O contrato inteiro também tem **Excluir**, e
leva parcelas e recebimentos junto (antes deixava recebimento órfão contando no
painel).

## Anamnese em português

Na aba Anamnese, **Ver em português**. Traduz pergunta e resposta pelo
**Workers AI da própria conta Cloudflare** e guarda o resultado — a tradução
não muda, e refazer a cada abertura custaria caro. A resposta original nunca é
substituída: a tradução sai embaixo, marcada com `pt ·`.

**Precisa do binding.** No Cloudflare Pages → Settings → Bindings, inclua um
binding do tipo **Workers AI** com o nome **`AI`**. Sem ele o botão diz o que
falta, em vez de quebrar a ficha.

O quadro azul do topo da anamnese agora traz **TMB e GET** junto da idade, peso
e altura. Com `*` quando o sexo não foi informado (calcula como feminino).

Respostas com volume (`2 litros`, `500ml`) saem com a conversão ao lado:
`≈ 67,6 fl oz · 8,5 cups`.

## O que mudou na tela inicial

- Os blocos ficam em **colunas**, não em grade. Recolhendo um, tudo que está
  embaixo sobe de verdade — antes a linha da grade mantinha a altura do bloco
  vizinho e sobrava um buraco.
- O aviso **"Falta acertar a tabela de planos"** saiu do topo. Continua na
  própria tela de Planos, que é onde se resolve.
- **Montar plano** saiu do cartão de formulário novo.
- **Vendeu e falta a ficha** ganhou **Dispensar**: apaga o link de formulário
  pendente e tira da lista. O cadastro e o contrato continuam.
- **Renovações em aberto** fala português: "vence em 12 dias" no lugar de
  "12d · a_abordar", e tem **Renovou** (abre o contrato novo) e **Não vai**.

## Relógios da barra lateral

Cada relógio da coluna azul é clicável e abre **quem está naquele fuso**, com
a caixa **"Mostrar só os ativos"** marcada. Desmarcando, aparece quem já
encerrou também.

## Busca por COD

Digitando **só número**, a busca vira busca por COD e casa pelo começo.
Procurando "201" vinham junto todos os telefones com 201 no meio e o COD certo
ficava perdido. Letra ou `+` no meio volta a procurar nome, apelido, e-mail e
telefone.

## Formas de pagamento

**Zelle é o padrão** e o primeiro da lista: a maior parte do que ele recebe vem
dos EUA. Trocando a moeda, a forma acompanha (dólar → zelle, real → pix) — até
ele escolher uma forma à mão, e aí o CRM não mexe mais.

## Lançar contrato já recebido: a data

A escolha entre **"tudo numa data só"** e **"cada parcela no próprio
vencimento"** virou um par de opções, e o campo da data fica sempre na tela.
Antes era um link que trocava o texto: escolhendo o parcelamento o campo saía
do caminho e não dava para corrigir o dia.

## Apagar paciente

A confirmação é escrever **DELETAR**. Era o nome completo — em cadastro dobrado
o nome é o mesmo dos dois lados, e ele apaga vários seguidos.

## Compromisso concluído

As caixinhas de **plano alimentar** e **treino** aparecem dentro do próprio
compromisso no instante em que ele marca "realizado". Era uma segunda janela
depois de salvar: dois cliques a mais em todo atendimento concluído.

## Quem chega pelo link

O cadastro criado pelo **link único do formulário** nasce **ativo**, não lead.
Quem chega por ali já fechou — o link é mandado depois da venda. Como lead,
sumia da lista de ativos e ele tinha de corrigir um por um.

## Filtro de quem está sem plano

Pacientes → filtro **Plano** → **"— sem plano cadastrado"**. É o traço na
coluna Plano: ou ninguém lançou o contrato, ou o contrato ficou solto de plano.
É por aqui que ele acha quem fechou e não teve o dinheiro lançado.

## Ainda não entra nesta fase

- Portal do paciente
- Disparo automático de WhatsApp (hoje o botão abre a conversa com a
  mensagem pronta)
