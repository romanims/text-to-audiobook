pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

const PROXY_URL = "https://tts-proxy.marisromani.workers.dev";

const authCredentialInput = document.getElementById("authCredential");
const voiceSelect = document.getElementById("voiceSelect");
const speedRange = document.getElementById("speedRange");
const speedValue = document.getElementById("speedValue");
const pdfFileInput = document.getElementById("pdfFile");

const estimateBox = document.getElementById("estimateBox");
const estimateSummary = document.getElementById("estimateSummary");
const estimateList = document.getElementById("estimateList");

const analyzeBtn = document.getElementById("analyzeBtn");
const aiPanel = document.getElementById("aiPanel");
const detectedBookInfo = document.getElementById("detectedBookInfo");
const pronunciationBox = document.getElementById("pronunciationBox");

const convertBtn = document.getElementById("convertBtn");
const statusBox = document.getElementById("statusBox");
const statusText = document.getElementById("statusText");
const progressFill = document.getElementById("progressFill");

const resultBox = document.getElementById("resultBox");
const audioPlayer = document.getElementById("audioPlayer");
const downloadBtn = document.getElementById("downloadBtn");

let cachedExtractedText = "";

const USD_TO_BRL = 5.80;

const COST_TIERS = [
  {
    id: "gemini",
    label: "Análise de Obra e Pronúncias (Gemini Flash)",
    fixedChars: 4000,
    usdPerMillion: 0.30,
    freeInfo: "Grátis na cota diária do AI Studio",
  },
  {
    id: "wavenet",
    label: "Google WaveNet (Masculina / Feminina)",
    usdPerMillion: 4.00,
    freeInfo: "Grátis até 4M caracteres/mês",
  },
  {
    id: "neural2",
    label: "Google Neural2 (Natural / Suave)",
    usdPerMillion: 16.00,
    freeInfo: "Grátis até 1M caracteres/mês",
  },
  {
    id: "elevenlabs",
    label: "ElevenLabs (Multilingual v2 — Ultra Natural)",
    usdPerMillion: 180.00,
    freeInfo: "Grátis até 10 mil caracteres/mês",
  },
];

authCredentialInput.value = localStorage.getItem("tts_auth_credential") || "";
authCredentialInput.addEventListener("input", () => {
  localStorage.setItem("tts_auth_credential", authCredentialInput.value.trim());
});

speedRange.addEventListener("input", () => {
  speedValue.textContent = `${parseFloat(speedRange.value).toFixed(2)}x`;
  updateCostEstimate();
});

pronunciationBox.addEventListener("input", updateCostEstimate);

function updateProgress(percent, message) {
  statusBox.classList.remove("hidden");
  progressFill.style.width = `${percent}%`;
  statusText.textContent = message;
}

// Extrai texto do PDF (permite limitar páginas para amostra rápida da IA)
async function extractTextFromPDF(file, maxPages = null) {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const totalPages = maxPages ? Math.min(pdf.numPages, maxPages) : pdf.numPages;
  let fullText = "";

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    if (!maxPages) {
      updateProgress(
        Math.round((pageNum / totalPages) * 20),
        `Lendo página ${pageNum} de ${totalPages}...`
      );
    }
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const pageStrings = textContent.items.map((item) => item.str);
    fullText += pageStrings.join(" ") + "\n\n";
  }

  return fullText;
}

// Converte o texto do textarea ("Original = Fonetica") em objeto
function parsePronunciationDictionary() {
  const dict = {};
  const lines = pronunciationBox.value.split("\n");
  for (const line of lines) {
    const parts = line.split("=");
    if (parts.length === 2) {
      const original = parts[0].trim();
      const phonetic = parts[1].trim();
      if (original && phonetic) {
        dict[original] = phonetic;
      }
    }
  }
  return dict;
}

// Escapa caracteres especiais para uso seguro em Regex
function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Limpeza profunda: corrige ligaduras, hífens, ruídos de PDF, consoantes duplas e dicionário
function cleanText(rawText, customDict = {}) {
  let text = rawText
    .normalize("NFKC")
    .replace(/\uFB00/g, "ff")
    .replace(/\uFB01/g, "fi")
    .replace(/\uFB02/g, "fl")
    .replace(/\uFB03/g, "ffi")
    .replace(/\uFB04/g, "ffl")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFD]/g, "")
    .replace(/[“”«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, " - ")
    .replace(/…/g, "...")
    .replace(/[*•▪◦■□◆◇★☆]+/g, " ")
    .replace(/([a-zA-ZÀ-ÿ])-\s*\n\s*([a-zA-ZÀ-ÿ])/g, "$1$2")
    .replace(/^\s*\d+\s*$/gm, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\r\n|\r/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ");

  const sortedKeys = Object.keys(customDict).sort((a, b) => b.length - a.length);
  for (const original of sortedKeys) {
    const regex = new RegExp(`\\b${escapeRegExp(original)}\\b`, "gi");
    text = text.replace(regex, customDict[original]);
  }

  text = text.replace(/([bdfghjklmnpqtvwxz])\1+/gi, "$1");

  return text.trim();
}

function formatCurrencyBRL(usdValue) {
  const brl = usdValue * USD_TO_BRL;
  if (brl < 0.01) return "R$ 0,00 (menos de 1 centavo)";
  return brl.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function updateCostEstimate() {
  if (!cachedExtractedText) return;

  const cleaned = cleanText(cachedExtractedText, parsePronunciationDictionary());
  const charCount = cleaned.length;
  const speed = parseFloat(speedRange.value) || 1.0;

  const totalMinutes = Math.max(1, Math.round(charCount / 900 / speed));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const durationLabel = hours > 0 ? `${hours}h ${mins}min` : `${mins}min`;

  estimateSummary.textContent = `📊 ${charCount.toLocaleString("pt-BR")} caracteres • Duração estimada: ~${durationLabel} (${speed.toFixed(2)}x)`;

  estimateList.innerHTML = COST_TIERS.map((tier) => {
    const charsToBill = tier.fixedChars || charCount;
    const usdCost = (charsToBill / 1_000_000) * tier.usdPerMillion;
    const brlFormatted = formatCurrencyBRL(usdCost);

    return `<li>
      <strong>${tier.label}:</strong> ${brlFormatted} <span style="color: #94a3b8;">(US$ ${usdCost.toFixed(3)})</span>
      <br><span style="font-size: 0.78rem; color: #38bdf8;">↳ ${tier.freeInfo}</span>
    </li>`;
  }).join("");

  estimateBox.classList.remove("hidden");
}

// Dispara a leitura e estimativa assim que o arquivo PDF é escolhido
pdfFileInput.addEventListener("change", async () => {
  const file = pdfFileInput.files[0];
  cachedExtractedText = "";

  if (!file) {
    estimateBox.classList.add("hidden");
    return;
  }

  aiPanel.classList.add("hidden");
  resultBox.classList.add("hidden");

  try {
    updateProgress(10, "Lendo PDF e calculando estimativa de custos...");
    cachedExtractedText = await extractTextFromPDF(file);
    statusBox.classList.add("hidden");
    updateCostEstimate();
  } catch (error) {
    console.error(error);
    updateProgress(0, `Erro ao ler PDF: ${error.message}`);
  }
});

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

// ETAPA 1: Analisa obra e busca pronúncias via Gemini + Google Search
analyzeBtn.addEventListener("click", async () => {
  const credential = authCredentialInput.value.trim();
  const file = pdfFileInput.files[0];

  if (!credential) {
    alert("Por favor, insira o Código de Acesso primeiro.");
    return;
  }
  if (!file) {
    alert("Por favor, selecione um arquivo PDF.");
    return;
  }

  analyzeBtn.disabled = true;
  analyzeBtn.textContent = "Analisando obra com Gemini...";

  try {
    updateProgress(15, "Extraindo amostra das primeiras páginas...");
    const sampleRaw = cachedExtractedText || (await extractTextFromPDF(file, 4));
    const sampleClean = sampleRaw.normalize("NFKC").replace(/\s+/g, " ").trim();

    updateProgress(55, "Identificando obra e mapeando pronúncias no Google...");
    const response = await fetch(PROXY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Access-Code": credential,
      },
      body: JSON.stringify({
        action: "analyze",
        fileName: file.name,
        sampleText: sampleClean.slice(0, 4000),
      }),
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error?.message || `Erro HTTP ${response.status}`);
    }

    const analysis = await response.json();
    detectedBookInfo.textContent = `Obra detectada: ${analysis.obra || file.name} (${analysis.genero || "prosa"})`;

    const entries = Object.entries(analysis.pronuncias || {});
    pronunciationBox.value = entries
      .map(([orig, fon]) => `${orig} = ${fon}`)
      .join("\n");

    aiPanel.classList.remove("hidden");
    updateCostEstimate();
    updateProgress(100, `Análise concluída! ${entries.length} termos mapeados.`);
  } catch (error) {
    console.error(error);
    updateProgress(0, `Erro na análise: ${error.message}`);
    alert(`Não foi possível analisar com IA: ${error.message}`);
  } finally {
    analyzeBtn.disabled = false;
    analyzeBtn.textContent = "1. Analisar Obra e Pronúncias (IA)";
  }
});

async function synthesizeChunk(text, credential, voiceName, speakingRate) {
  const isDirectGoogleKey = credential.startsWith("AIza");

  const endpoint = isDirectGoogleKey
    ? `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(credential)}`
    : PROXY_URL;

  const headers = { "Content-Type": "application/json" };
  if (!isDirectGoogleKey) {
    headers["X-Access-Code"] = credential;
  }

  const ttsPayload = {
    input: { text },
    voice: {
      languageCode: "pt-BR",
      name: voiceName,
    },
    audioConfig: {
      audioEncoding: "MP3",
      speakingRate: parseFloat(speakingRate),
    },
  };

  const body = isDirectGoogleKey
    ? ttsPayload
    : { action: "synthesize", payload: ttsPayload };

  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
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

// ETAPA 2: Gera o audiolivro e nomeia o MP3 com o modelo de voz (e velocidade, se != 1.00x)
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
    updateProgress(5, "Preparando texto do PDF...");
    const rawText = cachedExtractedText || (await extractTextFromPDF(file));

    updateProgress(22, "Limpando caracteres e aplicando dicionário fonético...");
    const customDict = parsePronunciationDictionary();
    const cleaned = cleanText(rawText, customDict);

    if (!cleaned) {
      throw new Error("Não foi possível extrair texto legível deste PDF.");
    }

    const chunks = splitTextIntoChunks(cleaned, 4500);
    const audioBuffers = [];

    for (let i = 0; i < chunks.length; i++) {
      const progressPercent = 25 + Math.round(((i + 1) / chunks.length) * 70);
      updateProgress(
        progressPercent,
        `Sintetizando bloco ${i + 1} de ${chunks.length} (${cleaned.length.toLocaleString("pt-BR")} caracteres)...`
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
    const voiceModel = voiceSelect.value.replace(/[^a-zA-Z0-9_-]/g, "_");
    const speedVal = parseFloat(speedRange.value).toFixed(2);
    const speedSuffix = speedVal !== "1.00" ? `_${speedVal}x` : "";

    audioPlayer.src = audioUrl;
    downloadBtn.href = audioUrl;
    downloadBtn.download = `${baseName}_${voiceModel}${speedSuffix}.mp3`;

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
