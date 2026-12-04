// Configura o worker do PDF.js
pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

const apiKeyInput = document.getElementById("apiKey");
const voiceSelect = document.getElementById("voiceSelect");
const speakingRateInput = document.getElementById("speakingRate");
const rateValueSpan = document.getElementById("rateValue");
const pdfFileInput = document.getElementById("pdfFile");
const cleanTextCheck = document.getElementById("cleanTextCheck");
const convertBtn = document.getElementById("convertBtn");
const statusBox = document.getElementById("statusBox");
const progressFill = document.getElementById("progressFill");
const statusText = document.getElementById("statusText");
const resultBox = document.getElementById("resultBox");
const audioPlayer = document.getElementById("audioPlayer");
const downloadLink = document.getElementById("downloadLink");

// Recupera API Key salva no navegador
apiKeyInput.value = localStorage.getItem("google_tts_api_key") || "";
apiKeyInput.addEventListener("input", () => {
  localStorage.setItem("google_tts_api_key", apiKeyInput.value.trim());
});

speakingRateInput.addEventListener("input", () => {
  rateValueSpan.textContent = `${parseFloat(speakingRateInput.value).toFixed(2)}x`;
});

function updateProgress(percent, message) {
  statusBox.classList.remove("hidden");
  progressFill.style.width = `${percent}%`;
  statusText.textContent = message;
}

// 1. Extrai texto do PDF
async function extractTextFromPDF(file) {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  let fullText = "";

  for (let i = 1; i <= pdf.numPages; i++) {
    updateProgress(
      Math.round((i / pdf.numPages) * 20),
      `Lendo página ${i} de ${pdf.numPages}...`
    );
    const page = await pdf.getPage(i);
    const textContent = await page.getTextContent();
    const pageText = textContent.items.map((item) => item.str).join(" ");
    fullText += pageText + "\n\n";
  }

  return fullText;
}

// 2. Limpeza do texto extraído
function cleanExtractedText(rawText) {
  return rawText
    // Junta palavras separadas por hífen no fim da linha (ex: "exem-\nplo" -> "exemplo")
    .replace(/([a-zA-ZÀ-ÿ])-\s*\n\s*([a-zA-ZÀ-ÿ])/g, "$1$2")
    // Remove linhas contendo apenas números (números de página isolados)
    .replace(/^\s*\d+\s*$/gm, "")
    // Substitui quebras de linha simples dentro de parágrafos por espaço
    .replace(/([^\n])\n([^\n])/g, "$1 $2")
    // Normaliza múltiplos espaços e múltiplas quebras de linha
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// 3. Quebra o texto em blocos de até maxChars sem cortar frases ao meio
function splitTextIntoChunks(text, maxChars = 4500) {
  const sentences = text.match(/[^.!?]+[.!?]+[\])'"`’”]*|.+/g) || [];
  const chunks = [];
  let currentChunk = "";

  for (const sentence of sentences) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;

    // Caso uma única frase exceda o limite máximo
    if (trimmed.length > maxChars) {
      if (currentChunk) {
        chunks.push(currentChunk.trim());
        currentChunk = "";
      }
      for (let i = 0; i < trimmed.length; i += maxChars) {
        chunks.push(trimmed.slice(i, i + maxChars));
      }
      continue;
    }

    if ((currentChunk + " " + trimmed).length > maxChars) {
      chunks.push(currentChunk.trim());
      currentChunk = trimmed;
    } else {
      currentChunk += (currentChunk ? " " : "") + trimmed;
    }
  }

  if (currentChunk.trim()) {
    chunks.push(currentChunk.trim());
  }

  return chunks;
}

// 4. Chama a API do Google Text-to-Speech para um bloco
async function synthesizeChunk(text, apiKey, voiceName, speakingRate) {
  const endpoint = `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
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
  // Converte Base64 para Uint8Array (bytes brutos do MP3)
  const binaryString = atob(data.audioContent);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

// Fluxo principal
convertBtn.addEventListener("click", async () => {
  const apiKey = apiKeyInput.value.trim();
  const file = pdfFileInput.files[0];

  if (!apiKey) {
    alert("Por favor, insira sua Google Cloud API Key.");
    return;
  }
  if (!file) {
    alert("Por favor, selecione um arquivo PDF.");
    return;
  }

  convertBtn.disabled = true;
  resultBox.classList.add("hidden");

  try {
    let text = await extractTextFromPDF(file);

    if (cleanTextCheck.checked) {
      updateProgress(22, "Limpando formatação do texto...");
      text = cleanExtractedText(text);
    }

    if (!text) {
      throw new Error("Nenhum texto selecionável foi encontrado neste PDF.");
    }

    const chunks = splitTextIntoChunks(text, 4500);
    const totalChars = text.length;
    const audioBuffers = [];

    for (let i = 0; i < chunks.length; i++) {
      const progress = 25 + Math.round(((i + 1) / chunks.length) * 75);
      updateProgress(
        progress,
        `Sintetizando bloco ${i + 1} de ${chunks.length} (${totalChars.toLocaleString("pt-BR")} caracteres totais)...`
      );

      const chunkBytes = await synthesizeChunk(
        chunks[i],
        apiKey,
        voiceSelect.value,
        speakingRateInput.value
      );
      audioBuffers.push(chunkBytes);
    }

    // Une todos os blocos MP3 em um único arquivo
    const finalBlob = new Blob(audioBuffers, { type: "audio/mp3" });
    const audioUrl = URL.createObjectURL(finalBlob);

    const outputName = file.name.replace(/\.pdf$/i, "") + ".mp3";
    audioPlayer.src = audioUrl;
    downloadLink.href = audioUrl;
    downloadLink.download = outputName;

    updateProgress(100, "Conversão concluída com sucesso!");
    resultBox.classList.remove("hidden");
  } catch (err) {
    console.error(err);
    updateProgress(0, `Erro: ${err.message}`);
  } finally {
    convertBtn.disabled = false;
  }
});