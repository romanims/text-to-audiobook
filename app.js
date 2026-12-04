// Configura o Worker do PDF.js
pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

const PROXY_URL = "https://tts-proxy.marisromani.workers.dev";

const authCredentialInput = document.getElementById("authCredential");
const voiceSelect = document.getElementById("voiceSelect");
const speedRange = document.getElementById("speedRange");
const speedValue = document.getElementById("speedValue");
const pdfFileInput = document.getElementById("pdfFile");
const convertBtn = document.getElementById("convertBtn");

const statusBox = document.getElementById("statusBox");
const statusText = document.getElementById("statusText");
const progressFill = document.getElementById("progressFill");

const resultBox = document.getElementById("resultBox");
const audioPlayer = document.getElementById("audioPlayer");
const downloadBtn = document.getElementById("downloadBtn");

// Recupera credencial salva no navegador do usuário
authCredentialInput.value = localStorage.getItem("tts_auth_credential") || "";
authCredentialInput.addEventListener("input", () => {
  localStorage.setItem("tts_auth_credential", authCredentialInput.value.trim());
});

// Atualiza label de velocidade
speedRange.addEventListener("input", () => {
  speedValue.textContent = `${parseFloat(speedRange.value).toFixed(2)}x`;
});

function updateProgress(percent, message) {
  statusBox.classList.remove("hidden");
  progressFill.style.width = `${percent}%`;
  statusText.textContent = message;
}

// 1. Extrai texto bruto de todas as páginas do PDF
async function extractTextFromPDF(file) {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  let fullText = "";

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    updateProgress(
      Math.round((pageNum / pdf.numPages) * 20),
      `Lendo página ${pageNum} de ${pdf.numPages}...`
    );
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const pageStrings = textContent.items.map((item) => item.str);
    fullText += pageStrings.join(" ") + "\n\n";
  }

  return fullText;
}

// 2. Limpeza com Regex para narração fluida
function cleanText(rawText) {
  return rawText
    .replace(/-\s*\n\s*/g, "") // Une palavras hifenizadas quebradas entre linhas
    .replace(/^\s*\d+\s*$/gm, "") // Remove números de página isolados
    .replace(/\r\n|\r/g, "\n")
    .replace(/\n{3,}/g, "\n\n") // Normaliza quebras excessivas
    .replace(/[ \t]{2,}/g, " ") // Remove múltiplos espaços seguidos
    .trim();
}

// 3. Divide o texto em blocos de até 4500 caracteres respeitando fim de frases
function splitTextIntoChunks(text, maxChars = 4500) {
  const sentences = text.match(/[^.!?]+[.!?]+[\])'"`’”]*|.+/g) || [text];
  const chunks = [];
  let currentChunk = "";

  for (const sentence of sentences) {
    const trimmedSentence = sentence.trim();
    if (!trimmedSentence) continue;

    if ((currentChunk + " " + trimmedSentence).length <= maxChars) {
      currentChunk = currentChunk
        ? `${currentChunk} ${trimmedSentence}`
        : trimmedSentence;
    } else {
      if (currentChunk) chunks.push(currentChunk);

      if (trimmedSentence.length > maxChars) {
        for (let i = 0; i < trimmedSentence.length; i += maxChars) {
          chunks.push(trimmedSentence.slice(i, i + maxChars));
        }
        currentChunk = "";
      } else {
        currentChunk = trimmedSentence;
      }
    }
  }

  if (currentChunk) chunks.push(currentChunk);
  return chunks;
}

// 4. Chama o Proxy (código de acesso) ou a API do Google diretamente (chave AIza...)
async function synthesizeChunk(text, credential, voiceName, speakingRate) {
  const isDirectGoogleKey = credential.startsWith("AIza");

  const endpoint = isDirectGoogleKey
    ? `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(credential)}`
    : PROXY_URL;

  const headers = { "Content-Type": "application/json" };
  if (!isDirectGoogleKey) {
    headers["X-Access-Code"] = credential;
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      input: { text },
      voice: {
        languageCode: "pt-BR",
        name: voiceName,
      },
      audioConfig: {
        audioEncoding: "MP3",
        speakingRate: parseFloat(speakingRate),
      },
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error?.message || `Erro HTTP ${response.status}`);
  }

  const data = await response.json();
  const binaryString = atob(data.audioContent);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

// 5. Concatena os buffers MP3 em um único Blob
function mergeAudioBuffers(buffers) {
  const totalLength = buffers.reduce((acc, buf) => acc + buf.length, 0);
  const merged = new Uint8Array(totalLength);
  let offset = 0;

  for (const buf of buffers) {
    merged.set(buf, offset);
    offset += buf.length;
  }

  return new Blob([merged], { type: "audio/mp3" });
}

// Fluxo Principal
convertBtn.addEventListener("click", async () => {
  const credential = authCredentialInput.value.trim();
  const file = pdfFileInput.files[0];

  if (!credential) {
    alert("Por favor, insira o Código de Acesso ou sua Google Cloud API Key.");
    return;
  }
  if (!file) {
    alert("Por favor, selecione um arquivo PDF.");
    return;
  }

  convertBtn.disabled = true;
  resultBox.classList.add("hidden");

  try {
    updateProgress(5, "Iniciando leitura do PDF...");
    const rawText = await extractTextFromPDF(file);

    updateProgress(22, "Limpando e formatando o texto...");
    const cleaned = cleanText(rawText);

    if (!cleaned) {
      throw new Error("Não foi possível extrair texto legível deste PDF.");
    }

    const chunks = splitTextIntoChunks(cleaned, 4500);
    const audioBuffers = [];

    for (let i = 0; i < chunks.length; i++) {
      const progressPercent = 25 + Math.round(((i + 1) / chunks.length) * 70);
      updateProgress(
        progressPercent,
        `Sintetizando bloco ${i + 1} de ${chunks.length} (${cleaned.length.toLocaleString("pt-BR")} caracteres totais)...`
      );

      const audioBytes = await synthesizeChunk(
        chunks[i],
        credential,
        voiceSelect.value,
        speedRange.value
      );
      audioBuffers.push(audioBytes);
    }

    updateProgress(98, "Unindo faixas de áudio MP3...");
    const finalBlob = mergeAudioBuffers(audioBuffers);
    const audioUrl = URL.createObjectURL(finalBlob);

    const baseName = file.name.replace(/\.pdf$/i, "");
    audioPlayer.src = audioUrl;
    downloadBtn.href = audioUrl;
    downloadBtn.download = `${baseName}.mp3`;

    updateProgress(100, "Conversão concluída com sucesso!");
    resultBox.classList.remove("hidden");
  } catch (error) {
    console.error(error);
    updateProgress(0, `Erro: ${error.message}`);
    alert(`Falha na conversão: ${error.message}`);
  } finally {
    convertBtn.disabled = false;
  }
});
