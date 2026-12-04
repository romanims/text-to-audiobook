pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

const PROXY_URL = "https://tts-proxy.marisromani.workers.dev";

// Controle das abas (Converter PDF vs. Guia de APIs e Vozes)
const tabConverter = document.getElementById("tabConverter");
const tabGuide = document.getElementById("tabGuide");
const converterView = document.getElementById("converterView");
const guideView = document.getElementById("guideView");

function switchTab(target) {
  const isGuide = target === "guide";
  tabConverter.classList.toggle("active", !isGuide);
  tabConverter.setAttribute("aria-selected", String(!isGuide));
  tabGuide.classList.toggle("active", isGuide);
  tabGuide.setAttribute("aria-selected", String(isGuide));

  converterView.classList.toggle("hidden", isGuide);
  guideView.classList.toggle("hidden", !isGuide);
}

tabConverter.addEventListener("click", () => switchTab("converter"));
tabGuide.addEventListener("click", () => switchTab("guide"));

const authCredentialInput = document.getElementById("authCredential");
const providerSelect = document.getElementById("providerSelect");
const voiceSelect = document.getElementById("voiceSelect");
const speedRange = document.getElementById("speedRange");
const speedValue = document.getElementById("speedValue");
const pdfFileInput = document.getElementById("pdfFile");

const pageRangeRow = document.getElementById("pageRangeRow");
const startPageInput = document.getElementById("startPageInput");
const endPageInput = document.getElementById("endPageInput");

const estimateBox = document.getElementById("estimateBox");
const estimateSummary = document.getElementById("estimateSummary");
const estimateList = document.getElementById("estimateList");

const analyzeBtn = document.getElementById("analyzeBtn");
const analyzeBtnLabel = document.getElementById("analyzeBtnLabel");
const aiPanel = document.getElementById("aiPanel");
const detectedBookInfo = document.getElementById("detectedBookInfo");
const genreSelect = document.getElementById("genreSelect");
const pronunciationBox = document.getElementById("pronunciationBox");

const convertBtn = document.getElementById("convertBtn");
const statusBox = document.getElementById("statusBox");
const statusText = document.getElementById("statusText");
const progressFill = document.getElementById("progressFill");

const resultBox = document.getElementById("resultBox");
const audioPlayer = document.getElementById("audioPlayer");
const downloadBtn = document.getElementById("downloadBtn");

let cachedPages = [];

const VOICES_BY_PROVIDER = {
  google: [
    { id: "pt-BR-Neural2-B", label: "Neural2-B (Masculina - Natural)", fileTag: "Google_Neural2-B" },
    { id: "pt-BR-Neural2-A", label: "Neural2-A (Feminina - Natural)", fileTag: "Google_Neural2-A" },
    { id: "pt-BR-Neural2-C", label: "Neural2-C (Feminina - Suave)", fileTag: "Google_Neural2-C" },
    { id: "pt-BR-Wavenet-B", label: "WaveNet-B (Masculina - Cota 4M)", fileTag: "Google_Wavenet-B" },
    { id: "pt-BR-Wavenet-A", label: "WaveNet-A (Feminina - Cota 4M)", fileTag: "Google_Wavenet-A" },
  ],
  elevenlabs: [
    { id: "21m00Tcm4TlvDq8ikWAM", label: "Rachel (Feminina - Narrativa Calma)", fileTag: "ElevenLabs_Rachel" },
    { id: "EXAVITQu4vr4xnSDxMaL", label: "Sarah (Feminina - Suave e Expressiva)", fileTag: "ElevenLabs_Sarah" },
    { id: "pNInz6obpgDQGcFmaJgB", label: "Adam (Masculina - Profunda / Audiolivro)", fileTag: "ElevenLabs_Adam" },
    { id: "onwK4e9ZLuTAKqWW03F9", label: "Daniel (Masculina - Firme e Clara)", fileTag: "ElevenLabs_Daniel" },
    { id: "XB0fDUnXU5powFXDhCwa", label: "Charlotte (Feminina - Literária)", fileTag: "ElevenLabs_Charlotte" },
  ],
};

function populateVoices() {
  if (!providerSelect || !voiceSelect) return;
  const provider = providerSelect.value || "google";
  const voices = VOICES_BY_PROVIDER[provider] || [];
  voiceSelect.innerHTML = voices
    .map((v) => `<option value="${v.id}" data-filetag="${v.fileTag}">${v.label}</option>`)
    .join("");

  if (speedRange) {
    speedRange.max = provider === "elevenlabs" ? "1.2" : "1.5";
    if (parseFloat(speedRange.value) > parseFloat(speedRange.max)) {
      speedRange.value = speedRange.max;
      if (speedValue) {
        speedValue.textContent = `${parseFloat(speedRange.value).toFixed(2)}x`;
      }
    }
  }
}

populateVoices();
document.addEventListener("DOMContentLoaded", populateVoices);

providerSelect.addEventListener("change", () => {
  populateVoices();
  updateCostEstimate();
});

const USD_TO_BRL = 5.80;

const COST_TIERS = [
  {
    id: "gemini",
    label: "Análise de Obra e Pronúncias (Gemini Flash)",
    fixedChars: 12000,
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

startPageInput.addEventListener("input", updateCostEstimate);
endPageInput.addEventListener("input", updateCostEstimate);
genreSelect.addEventListener("change", updateCostEstimate);
pronunciationBox.addEventListener("input", updateCostEstimate);

function updateProgress(percent, message) {
  statusBox.classList.remove("hidden");
  progressFill.style.width = `${percent}%`;
  statusText.textContent = message;
}

async function extractPagesFromPDF(file) {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const pages = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    updateProgress(
      Math.round((pageNum / pdf.numPages) * 20),
      `Lendo página ${pageNum} de ${pdf.numPages}...`
    );
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();

    let lastY = null;
    let pageText = "";
    for (const item of textContent.items) {
      const currentY = item.transform ? item.transform[5] : null;
      if (lastY !== null && currentY !== null && Math.abs(currentY - lastY) > 6) {
        pageText += "\n";
      } else if (pageText && !pageText.endsWith(" ") && !pageText.endsWith("\n")) {
        pageText += " ";
      }
      pageText += item.str;
      lastY = currentY;
    }
    pages.push(pageText.trim());
  }

  return pages;
}

function stripRunningHeadersAndFooters(pagesSlice) {
  if (pagesSlice.length < 4) return pagesSlice.join("\n\n");

  const firstLineCounts = {};
  const lastLineCounts = {};

  const splitPages = pagesSlice.map((p) =>
    p.split("\n").map((l) => l.trim()).filter(Boolean)
  );

  for (const lines of splitPages) {
    if (lines.length < 3) continue;
    const firstNorm = lines[0].replace(/\d+/g, "").trim().toLowerCase();
    const lastNorm = lines[lines.length - 1].replace(/\d+/g, "").trim().toLowerCase();

    if (firstNorm.length >= 3 && firstNorm.length <= 80) {
      firstLineCounts[firstNorm] = (firstLineCounts[firstNorm] || 0) + 1;
    }
    if (lastNorm.length >= 3 && lastNorm.length <= 80) {
      lastLineCounts[lastNorm] = (lastLineCounts[lastNorm] || 0) + 1;
    }
  }

  const threshold = Math.max(2, Math.floor(pagesSlice.length * 0.3));

  const cleanedPages = splitPages.map((lines) => {
    if (lines.length < 3) return lines.join("\n");
    const copy = [...lines];

    const firstNorm = copy[0].replace(/\d+/g, "").trim().toLowerCase();
    if (firstLineCounts[firstNorm] >= threshold) {
      copy.shift();
    }

    const lastNorm = copy[copy.length - 1].replace(/\d+/g, "").trim().toLowerCase();
    if (lastLineCounts[lastNorm] >= threshold) {
      copy.pop();
    }

    return copy.join("\n");
  });

  return cleanedPages.join("\n\n");
}

function getSelectedPagesSlice() {
  if (!cachedPages.length) return [];
  const total = cachedPages.length;
  const start = Math.max(1, Math.min(total, parseInt(startPageInput.value, 10) || 1));
  const end = Math.max(start, Math.min(total, parseInt(endPageInput.value, 10) || total));
  return cachedPages.slice(start - 1, end);
}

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

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function cleanText(rawText, customDict = {}, genre = "prosa") {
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
    .replace(/\r\n|\r/g, "\n");

  if (genre === "poesia") {
    text = text
      .replace(/\n{2,}/g, " ... \n\n")
      .replace(/([^\n.!?:;])\n([^\n])/g, "$1, $2");
  } else if (genre === "tecnico") {
    text = text
      .replace(/^\s*[a-eA-E]\)\s+/gm, ". ")
      .replace(/\n{2,}/g, ". \n\n")
      .replace(/([^\n.!?:;])\n([^\n])/g, "$1 $2");
  } else {
    text = text
      .replace(/\n{2,}/g, "\n\n")
      .replace(/([^\n.!?:;—-])\n([^\n])/g, "$1 $2");
  }

  text = text.replace(/[ \t]{2,}/g, " ");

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
  if (!cachedPages.length) return;

  const selectedSlice = getSelectedPagesSlice();
  const mergedWithoutHeaders = stripRunningHeadersAndFooters(selectedSlice);
  const cleaned = cleanText(
    mergedWithoutHeaders,
    parsePronunciationDictionary(),
    genreSelect.value
  );

  const charCount = cleaned.length;
  const speed = parseFloat(speedRange.value) || 1.0;

  const totalMinutes = Math.max(1, Math.round(charCount / 900 / speed));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const durationLabel = hours > 0 ? `${hours}h ${mins}min` : `${mins}min`;

  estimateSummary.textContent = `${selectedSlice.length} pág. selecionadas (${charCount.toLocaleString("pt-BR")} caracteres) • Duração estimada: ~${durationLabel} (${speed.toFixed(2)}x)`;

  estimateList.innerHTML = COST_TIERS.map((tier) => {
    const charsToBill = tier.fixedChars || charCount;
    const usdCost = (charsToBill / 1_000_000) * tier.usdPerMillion;
    const brlFormatted = formatCurrencyBRL(usdCost);

    return `<li>
      <strong>${tier.label}:</strong> ${brlFormatted} <span class="estimate-usd">(US$ ${usdCost.toFixed(3)})</span>
      <br><span class="estimate-free">${tier.freeInfo}</span>
    </li>`;
  }).join("");

  estimateBox.classList.remove("hidden");
}

pdfFileInput.addEventListener("change", async () => {
  const file = pdfFileInput.files[0];
  cachedPages = [];

  if (!file) {
    pageRangeRow.classList.add("hidden");
    estimateBox.classList.add("hidden");
    return;
  }

  aiPanel.classList.add("hidden");
  resultBox.classList.add("hidden");

  try {
    updateProgress(10, "Mapeando páginas e calculando estimativa...");
    cachedPages = await extractPagesFromPDF(file);

    startPageInput.value = 1;
    startPageInput.max = cachedPages.length;
    endPageInput.value = cachedPages.length;
    endPageInput.max = cachedPages.length;
    pageRangeRow.classList.remove("hidden");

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

analyzeBtn.addEventListener("click", async () => {
  const credential = authCredentialInput.value.trim();
  const file = pdfFileInput.files[0];

  if (!credential) {
    alert("Por favor, insira a senha de acesso primeiro.");
    return;
  }
  if (!file) {
    alert("Por favor, selecione um arquivo PDF.");
    return;
  }

  analyzeBtn.disabled = true;
  analyzeBtnLabel.textContent = "Analisando obra com Gemini...";

  try {
    updateProgress(15, "Preparando amostra numerada das primeiras páginas...");
    if (!cachedPages.length) {
      cachedPages = await extractPagesFromPDF(file);
    }

    const previewPages = cachedPages
      .slice(0, 15)
      .map((content, idx) => `[PÁGINA ${idx + 1}]\n${content}`)
      .join("\n\n");

    const sampleClean = previewPages.normalize("NFKC").trim();

    updateProgress(55, "Identificando obra, página inicial e pronúncias no Google...");
    const response = await fetch(PROXY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Access-Code": credential,
      },
      body: JSON.stringify({
        action: "analyze",
        fileName: file.name,
        sampleText: sampleClean.slice(0, 12000),
      }),
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error?.message || `Erro HTTP ${response.status}`);
    }

    const analysis = await response.json();

    if (
      analysis.paginaInicio &&
      Number.isInteger(analysis.paginaInicio) &&
      analysis.paginaInicio >= 1 &&
      analysis.paginaInicio <= cachedPages.length
    ) {
      startPageInput.value = analysis.paginaInicio;
    }

    if (["prosa", "poesia", "tecnico"].includes(analysis.genero)) {
      genreSelect.value = analysis.genero;
    }

    detectedBookInfo.textContent = `Obra: ${analysis.obra || file.name} • Início sugerido: pág. ${startPageInput.value}`;

    const entries = Object.entries(analysis.pronuncias || {});
    pronunciationBox.value = entries
      .map(([orig, fon]) => `${orig} = ${fon}`)
      .join("\n");

    aiPanel.classList.remove("hidden");
    updateCostEstimate();
    updateProgress(100, `Análise concluída! Início na pág. ${startPageInput.value} e ${entries.length} termos mapeados.`);
  } catch (error) {
    console.error(error);
    updateProgress(0, `Erro na análise: ${error.message}`);
    alert(`Não foi possível analisar com IA: ${error.message}`);
  } finally {
    analyzeBtn.disabled = false;
    analyzeBtnLabel.textContent = "Analisar obra, páginas e pronúncias";
  }
});

async function synthesizeChunk(text, credential, provider, voiceId, speakingRate) {
  if (provider === "elevenlabs") {
    const isDirectElevenLabsKey = credential.startsWith("sk_");

    if (isDirectElevenLabsKey) {
      const elResponse = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "xi-api-key": credential,
            "Accept": "audio/mpeg",
          },
          body: JSON.stringify({
            text,
            model_id: "eleven_multilingual_v2",
            voice_settings: {
              stability: 0.5,
              similarity_boost: 0.75,
              speed: parseFloat(speakingRate) || 1.0,
            },
          }),
        }
      );

      if (!elResponse.ok) {
        const errData = await elResponse.json().catch(() => ({}));
        throw new Error(errData.detail?.message || `Erro ElevenLabs HTTP ${elResponse.status}`);
      }

      const arrayBuffer = await elResponse.arrayBuffer();
      return new Uint8Array(arrayBuffer);
    }

    const response = await fetch(PROXY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Access-Code": credential,
      },
      body: JSON.stringify({
        action: "synthesize_elevenlabs",
        text,
        voiceId,
        speed: parseFloat(speakingRate) || 1.0,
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
      name: voiceId,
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

convertBtn.addEventListener("click", async () => {
  const credential = authCredentialInput.value.trim();
  const file = pdfFileInput.files[0];
  const provider = providerSelect.value;

  if (!credential) {
    alert("Por favor, insira a senha de acesso.");
    return;
  }
  if (!file) {
    alert("Por favor, selecione um arquivo PDF.");
    return;
  }

  convertBtn.disabled = true;
  resultBox.classList.add("hidden");

  try {
    updateProgress(5, "Extraindo intervalo de páginas selecionado...");
    if (!cachedPages.length) {
      cachedPages = await extractPagesFromPDF(file);
    }

    const selectedSlice = getSelectedPagesSlice();
    const withoutHeaders = stripRunningHeadersAndFooters(selectedSlice);

    updateProgress(22, "Limpando caracteres, ajustando prosódia e aplicando pronúncias...");
    const customDict = parsePronunciationDictionary();
    const cleaned = cleanText(withoutHeaders, customDict, genreSelect.value);

    if (!cleaned) {
      throw new Error("Não foi possível extrair texto legível do intervalo selecionado.");
    }

    const maxChunkSize = provider === "elevenlabs" ? 2500 : 4500;
    const chunks = splitTextIntoChunks(cleaned, maxChunkSize);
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
        provider,
        voiceSelect.value,
        speedRange.value
      );
      audioBuffers.push(audioBytes);
    }

    updateProgress(98, "Unindo faixas de áudio MP3...");
    const finalBlob = mergeAudioBuffers(audioBuffers);
    const audioUrl = URL.createObjectURL(finalBlob);

    const baseName = file.name.replace(/\.pdf$/i, "");
    const selectedOption = voiceSelect.options[voiceSelect.selectedIndex];
    const voiceTag = selectedOption?.dataset?.filetag || voiceSelect.value.replace(/[^a-zA-Z0-9_-]/g, "_");
    const speedVal = parseFloat(speedRange.value).toFixed(2);
    const speedSuffix = speedVal !== "1.00" ? `_${speedVal}x` : "";

    audioPlayer.src = audioUrl;
    downloadBtn.href = audioUrl;
    downloadBtn.download = `${baseName}_${voiceTag}${speedSuffix}.mp3`;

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
