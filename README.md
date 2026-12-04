# Text to Audiobook

Aplicação web **100% client-side** para extração, limpeza e conversão de documentos em audiolivros MP3 utilizando a **Google Cloud Text-to-Speech API**.

🔗 **Acesse o app ao vivo:** `https://romanims.github.io/text-to-audiobook/`

---

## Sobre o Projeto

O **Text to Audiobook** nasceu da necessidade de transformar arquivos de texto longo (como livros e artigos em PDF) em arquivos de áudio MP3 contínuos e agradáveis de ouvir, sem depender de servidores backend ou custos de hospedagem.

Todo o processamento — desde a leitura binária do documento até a concatenação dos blocos de áudio — ocorre diretamente no navegador do usuário.

### Funcionalidades do MVP
* **Extração de texto no navegador:** Leitura de páginas via `PDF.js` sem upload de documentos para servidores externos.
* **Pré-processamento e limpeza via Regex:** Remoção automática de números de página isolados, junção de palavras hifenizadas em quebras de linha e normalização de parágrafos para evitar pausas artificiais na narração.
* **Chunking inteligente:** Segmentação automática do texto em blocos de até 4.500 caracteres respeitando o limite da API (5.000 caracteres/requisição) sem cortar frases ao meio.
* **Síntese neural e concatenação binária:** Conversão dos retornos em Base64 para `Uint8Array` e união sequencial dos buffers em um único arquivo `.mp3` pronto para reprodução ou download offline.
* **Controle de voz e ritmo:** Suporte às vozes neurais em Português (`Neural2` e `WaveNet`) e ajuste fino de velocidade de fala (`0.70x` a `1.50x`).
* **Privacidade e segurança:** A chave de API do Google Cloud é armazenada exclusivamente no `localStorage` do navegador do usuário e nunca é exposta no código-fonte.

---

## Arquitetura e Tecnologias

* **HTML5 & CSS3:** Interface responsiva com tema escuro e feedback visual de progresso em tempo real.
* **JavaScript (Vanilla ES6+):** Manipulação assíncrona (`async/await`), `Fetch API`, Expressões Regulares, `TypedArrays` (`Uint8Array`) e `Blob API`.
* **Mozilla PDF.js:** Parsing e extração de texto de arquivos PDF diretamente no front-end.
* **Google Cloud Text-to-Speech API:** Síntese de voz neural via REST.
* **GitHub Pages:** Hospedagem estática contínua.

---

## Como Usar

1. Acesse a [aplicação web](https://romanims.github.io/text-to-audiobook/).
2. Insira sua **Google Cloud API Key** (com a *Cloud Text-to-Speech API* ativada no Google Cloud Console).
3. Escolha a voz desejada e a velocidade da narração.
4. Selecione o arquivo `.pdf` e clique em **Gerar Audiolivro (MP3)**.
5. Acompanhe o progresso e, ao finalizar, ouça no player integrado ou baixe o `.mp3`.

> **Nota de Segurança:** Caso hospede sua própria versão, restrinja sua API Key no Google Cloud Console tanto por **HTTP Referrer** (domínio do GitHub Pages) quanto por **API** (apenas *Cloud Text-to-Speech API*).

---

## Roadmap (Próximas Evoluções)

- [ ] **Suporte multilíngue dinâmico:** Identificação de termos e expressões estrangeiras (inglês, espanhol, francês) em meio a textos em PT-BR utilizando tags SSML (`<lang xml:lang="...">`) para pronúncia nativa correta.
- [ ] **Novos formatos de entrada:** Expansão dos parsers client-side para suportar `.epub` (via JSZip + DOMParser com opção de exportação por capítulo), `.docx` (via Mammoth.js), `.txt` e `.md`.
- [ ] **Adaptação prosódica por gênero textual:** Perfis de leitura dedicados para **Prosa** (pausas naturais entre parágrafos), **Poesia** (preservação de quebras de verso e pausas entre estrofes) e **Instruções/Conteúdo Técnico** (pausas estruturadas em listas e passos).
- [ ] **Prévia e estimativa pré-conversão:** Exibição do texto limpo, contagem total de caracteres e estimativa de consumo da cota gratuita antes do envio à API.

---

## Licença

Distribuído sob a licença MIT. Veja o arquivo `LICENSE` para mais detalhes.
