# ZENITH DÓLAR

Plataforma web para acompanhar, converter e analisar a cotação do dólar em relação ao real (USD/BRL).

- **Cotação PTAX oficial** do Banco Central do Brasil, com data, horário de divulgação e variação diária
- **Referência × cotação praticada**: PTAX, dólar comercial de mercado e estimativas com spread + IOF (cartão, conta global, espécie)
- **Conversor** US$ ⇄ R$ com atualização automática, inversão de moedas, cotação manual e exibição da taxa usada
- **Histórico e gráficos**: períodos de 7 dias a 5 anos ou datas personalizadas, variação percentual, máxima, mínima, média, dias de alta e de baixa, exportação CSV
- **Simulador de compras internacionais**: spread e IOF configuráveis, taxas extras (% , R$ ou US$) e comparação de cenários
- **Calculadora de viagem**: orçamento diário/total, reserva, divisão entre formas de pagamento e comparação de cotações de casas de câmbio
- **Histórico de conversões** salvo em banco de dados próprio, com exclusão individual ou total
- Layout responsivo (celular e computador), tema claro e escuro

> Os valores de spread e IOF são estimativas configuráveis. O IOF padrão de 3,5% corresponde à alíquota vigente para cartões internacionais e compra de moeda (Decreto 12.499/2025). Confirme sempre as condições com sua instituição financeira.

---

## Requisitos

- **Node.js 22.13 ou superior** (recomendado: 22 LTS ou 24). Baixe em <https://nodejs.org>.
- Nenhuma outra dependência: o projeto **não usa pacotes npm**. Servidor, banco de dados (SQLite embutido no Node) e testes usam apenas recursos nativos.

## Instalação e execução

```bash
git clone https://github.com/<seu-usuario>/zenith-dolar.git
cd zenith-dolar
npm start
```

Abra <http://localhost:3000>.

| Comando | O que faz |
|---|---|
| `npm start` | Inicia a aplicação (consulta a PTAX real no Banco Central) |
| `npm run dev` | Inicia e reinicia automaticamente ao salvar arquivos |
| `npm run dev:demo` | **Modo demonstração**, sem internet: usa um simulador do Banco Central. A interface avisa que os dados são simulados |
| `npm test` | Executa os testes automatizados |
| `npm run test:coverage` | Testes com relatório de cobertura |
| `npm run check` | Verifica a sintaxe de todos os arquivos |

### No VS Code

1. **Arquivo → Abrir pasta…** e escolha `zenith-dolar`.
2. Aba **Executar e depurar** (Ctrl+Shift+D) → escolha *ZENITH DÓLAR (servidor)* e pressione F5.
3. Ou, no terminal integrado (Ctrl+`), rode `npm start`.

### Configuração (opcional)

Copie `.env.example` para `.env` para mudar porta, caminho do banco etc. **Nenhuma senha ou chave é necessária**, porque as fontes de cotação são públicas. O arquivo `.env` está no `.gitignore`.

---

## Arquitetura

```
zenith-dolar/
├── shared/            Regras de negócio usadas no navegador E no servidor
│   ├── decimal.js       Aritmética decimal exata (BigInt) — sem ponto flutuante
│   ├── validation.js    Leitura de números pt-BR ("1.234,56"), limites e datas
│   └── calculators.js   Conversão, cotação efetiva, compras, viagem, estatísticas
├── server/            API REST em Node.js (módulo http nativo)
│   ├── index.js         Ponto de entrada
│   ├── app.js           Montagem: API, arquivos estáticos, segurança
│   ├── config.js        Variáveis de ambiente
│   ├── routes/api.js    Rotas /api/*
│   ├── services/        PTAX (Banco Central) e cotação comercial de mercado
│   ├── db/database.js   SQLite (node:sqlite), migrações e repositórios
│   └── lib/             HTTP, datas
├── public/            Frontend (HTML, CSS e JavaScript em módulos, sem build)
│   ├── js/views/        Telas: painel, conversor, histórico, compras, viagem, registros
│   ├── js/chart.js      Gráfico SVG interativo próprio
│   └── css/styles.css   Identidade visual
├── tests/             Testes unitários e de integração (node:test)
├── scripts/           Modo demonstração e verificação de sintaxe
├── Dockerfile, render.yaml, .github/workflows/ci.yml
└── data/              Banco SQLite local (não versionado)
```

**Por que assim:** zero dependências significa instalação instantânea, nada para atualizar por segurança e hospedagem simples. As regras de cálculo ficam num único módulo compartilhado: o navegador calcula em tempo real enquanto a pessoa digita, e o servidor **recalcula e valida tudo** antes de gravar.

### Precisão monetária

Todo cálculo usa `shared/decimal.js`: números são inteiros `BigInt` com 12 casas decimais internas e arredondamento explícito *half-up* (centavos para reais, 4 casas para cotações). Valores trafegam como texto (`"5.4321"`) e são gravados como `TEXT` no banco. Nos simuladores, cada linha é arredondada em centavos e o total é a soma das linhas, como numa fatura real.

### Fontes de cotação

| Tipo | Fonte | Uso |
|---|---|---|
| Referência | [API PTAX do Banco Central](https://dadosabertos.bcb.gov.br/dataset/dolar-americano-usd-todos-os-boletins-diarios) (`CotacaoDolarPeriodo`) | Cotação oficial e histórico |
| Comercial (opcional) | AwesomeAPI `USD-BRL` | Mostra o mercado "ao vivo"; se falhar, o app segue só com a PTAX |
| Praticada (estimada) | PTAX × (1 + spread) × (1 + IOF) | Cartão, conta global, espécie, com percentuais editáveis |

**Tratamento de falhas:** cache em memória (5 min) e toda cotação recebida é gravada no SQLite. Se o Banco Central estiver fora do ar, a aplicação exibe o último dado salvo com aviso de "desatualizado". Sem nenhum dado, retorna erro 503 claro e a interface oferece a cotação manual.

### API

| Método e rota | Descrição |
|---|---|
| `GET /api/health` | Status |
| `GET /api/quote` | PTAX mais recente, cotação comercial e estimativas praticadas |
| `GET /api/history?period=30d` ou `?start=AAAA-MM-DD&end=AAAA-MM-DD` | Série histórica e estatísticas (períodos: 7d, 30d, 90d, 6m, 1y, 5y) |
| `POST /api/convert` | `{amount, rate, direction: "USD_BRL" \| "BRL_USD"}` |
| `POST /api/simulate/purchase` | Compra única ou `{scenarios: [...]}` para comparar |
| `POST /api/simulate/travel` | Orçamento de viagem |
| `POST /api/simulate/quotes` | Comparação de cotações de compra de moeda |
| `GET / POST / DELETE /api/conversions[/:id]` | Histórico de conversões |

Erros seguem o formato `{"error": {"code", "message", "field"}}` com mensagens em português.

### Segurança

Cabeçalhos CSP, `X-Frame-Options`, `nosniff`; limite de tamanho de requisição; limitação de requisições por IP; proteção contra *path traversal*; todo texto do usuário é escapado na interface; nenhum segredo no repositório.

---

## Testes

```bash
npm test
```

40 testes cobrem: aritmética decimal, leitura de números em formato brasileiro, todos os cálculos (com valores conferidos à mão), cliente PTAX (URL OData, fins de semana, falhas de rede, erro HTTP, fallback para cache), e a API completa de ponta a ponta com um simulador do Banco Central. O CI do GitHub roda os testes em Node 22 e 24 a cada push.

---

## Publicação na internet

A aplicação precisa de um servidor Node.js com **disco persistente** (por causa do SQLite).

**Render (recomendado, usa o `render.yaml` incluído)**
1. Crie uma conta em <https://render.com> e conecte o GitHub.
2. *New → Blueprint* → selecione o repositório. O Render lê o `render.yaml`, constrói o `Dockerfile` e cria um disco de 1 GB para o banco.
3. Ao terminar, você recebe um endereço `https://zenith-dolar.onrender.com`.

**Outras opções:** Railway ou Fly.io (ambos aceitam o `Dockerfile`; monte um volume em `/app/data`), ou qualquer VPS com Node 22+ (`npm start` atrás de um proxy HTTPS).

**Docker local:**
```bash
docker build -t zenith-dolar .
docker run -p 3000:3000 -v zenith-data:/app/data zenith-dolar
```

> Em planos gratuitos sem disco, o app funciona, mas o histórico de conversões é apagado a cada reinício.

---

## Avisos

Ferramenta de planejamento e informação. Não constitui recomendação financeira. A PTAX é divulgada pelo Banco Central em dias úteis; valores praticados por instituições variam.
