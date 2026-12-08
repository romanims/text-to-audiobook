pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

const PROXY_URL = "https://tts-proxy.marisromani.workers.dev";

const tabs = ["tabConverter", "tabEstimate", "tabGuide"].map((id) => document.getElementById(id));

function switchTab(selected, focus = false) {
  for (const tab of tabs) {
    const active = tab === selected;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).classList.toggle("hidden", !active);
  }
  if (focus) selected.focus();
}

tabs.forEach((tab, index) => {
  tab.addEventListener("click", () => switchTab(tab));
  tab.addEventListener("keydown", (event) => {
    const next = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    switchTab(tabs[next], true);
  });
});
document.getElementById("estimateBack").addEventListener("click", () => switchTab(tabs[0], true));

const authCredentialInput = document.getElementById("authCredential");
const providerSelect = document.getElementById("providerSelect");
const voiceSelect = document.getElementById("voiceSelect");
const speedRange = document.getElementById("speedRange");
const speedValue = document.getElementById("speedValue");
const pdfFileInput = document.getElementById("pdfFile");

const pageRangeRow = document.getElementById("pageRangeRow");
const startUnitLabel = document.getElementById("startUnitLabel");
const endUnitLabel = document.getElementById("endUnitLabel");
const startPageInput = document.getElementById("startPageInput");
const endPageInput = document.getElementById("endPageInput");

const estimateBox = document.getElementById("estimateBox");
const estimateSummary = document.getElementById("estimateSummary");
const estimateList = document.getElementById("estimateList");

const estimateEmpty = document.getElementById("estimateEmpty");
const estimateBack = document.getElementById("estimateBack");
const analysisStatus = document.getElementById("analysisStatus");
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

let cachedSegments = [];
let currentUnitNoun = { singular: "trecho", plural: "trechos" };
let allowedProviders = ["google", "azure", "elevenlabs"];

const analysisCache = new Map();
let analysisRequest = null;
let isReading = false;
let isConverting = false;
let analyzedFile = null;

function syncConvertState() {
  convertBtn.disabled = isReading || Boolean(analysisRequest) || isConverting;
}

function getFileSignature(file) {
  if (!file) return "";
  return `${file.name}::${file.size}::${file.lastModified}`;
}

function applyAnalysisResult(analysis, fileName, previous) {
  if (
    startPageInput &&
    startPageInput.value === previous.start &&
    analysis.paginaInicio &&
    Number.isInteger(analysis.paginaInicio) &&
    analysis.paginaInicio >= 1 &&
    analysis.paginaInicio <= (Number(endPageInput.value) || cachedSegments.length)
  ) {
    startPageInput.value = analysis.paginaInicio;
  }

  if (genreSelect?.value === previous.genre && ["prosa", "poesia", "tecnico"].includes(analysis.genero)) {
    genreSelect.value = analysis.genero;
  }

  if (detectedBookInfo) {
    detectedBookInfo.textContent = `Obra/Texto: ${analysis.obra || fileName} • Início da leitura: ${currentUnitNoun.singular} ${startPageInput?.value || 1}`;
  }

  const entries = Object.entries(analysis.pronuncias || {});
  if (pronunciationBox?.value === previous.dictionary) {
    pronunciationBox.value = entries
      .map(([orig, fon]) => `${orig} = ${fon}`)
      .join("\n");
  }

  if (aiPanel) aiPanel.classList.remove("hidden");
  updateCostEstimate();
  return entries.length;
}

const VOICES_BY_PROVIDER = {
  google: [
    { id: "pt-BR-Neural2-B", label: "Neural2-B (Masculina - Natural)", fileTag: "Google_Neural2-B" },
    { id: "pt-BR-Neural2-A", label: "Neural2-A (Feminina - Natural)", fileTag: "Google_Neural2-A" },
    { id: "pt-BR-Neural2-C", label: "Neural2-C (Feminina - Suave)", fileTag: "Google_Neural2-C" },
    { id: "pt-BR-Wavenet-B", label: "WaveNet-B (Masculina - Cota 4M)", fileTag: "Google_Wavenet-B" },
    { id: "pt-BR-Wavenet-A", label: "WaveNet-A (Feminina - Cota 4M)", fileTag: "Google_Wavenet-A" },
  ],
  azure: [
    { id: "pt-BR-FranciscaNeural", label: "Francisca (Feminina - Natural e Fluida)", fileTag: "Azure_Francisca" },
    { id: "pt-BR-AntonioNeural", label: "Antonio (Masculina - Claro e Estável)", fileTag: "Azure_Antonio" },
    { id: "pt-BR-ThalitaNeural", label: "Thalita (Feminina - Expressiva)", fileTag: "Azure_Thalita" },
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

function applyProviderPermissions(providers) {
  allowedProviders = Array.isArray(providers) && providers.length ? providers : ["google", "azure"];
  if (!providerSelect) return;

  Array.from(providerSelect.options).forEach((opt) => {
    const isAllowed = allowedProviders.includes(opt.value);
    opt.disabled = !isAllowed;
    opt.hidden = !isAllowed;
  });

  if (!allowedProviders.includes(providerSelect.value)) {
    providerSelect.value = allowedProviders[0];
    populateVoices();
    updateCostEstimate();
  }
}

async function syncAccessPermissions() {
  const credential = authCredentialInput?.value.trim() || "";
  if (!credential) {
    applyProviderPermissions(["google", "azure", "elevenlabs"]);
    return;
  }

  if (credential.startsWith("sk_")) {
    applyProviderPermissions(["google", "azure", "elevenlabs"]);
    return;
  }

  try {
    const res = await fetch(PROXY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Access-Code": credential,
      },
      body: JSON.stringify({ action: "check_access" }),
    });
    if (!res.ok) return;
    const data = await res.json();
    if (Array.isArray(data.allowedProviders)) {
      applyProviderPermissions(data.allowedProviders);
    }
  } catch (_) {
    // Falha de rede momentânea não bloqueia a interface
  }
}

populateVoices();
document.addEventListener("DOMContentLoaded", () => {
  populateVoices();
});

if (providerSelect) {
  providerSelect.addEventListener("change", () => {
    populateVoices();
    updateCostEstimate();
  });
}

const USD_TO_BRL = 5.80;

const COST_TIERS = [
  {
    id: "gemini",
    label: "Análise de Texto e Pronúncias (Gemini Flash)",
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
    id: "azure_neural",
    label: "Microsoft Azure Neural (Francisca / Antonio)",
    usdPerMillion: 15.00,
    freeInfo: "Grátis até 500 mil caracteres/mês (F0)",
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

if (authCredentialInput) {
  authCredentialInput.value = localStorage.getItem("tts_auth_credential") || "";
  let accessTimer = null;
  authCredentialInput.addEventListener("input", () => {
    localStorage.setItem("tts_auth_credential", authCredentialInput.value.trim());
    clearTimeout(accessTimer);
    accessTimer = setTimeout(syncAccessPermissions, 250);
  });
  authCredentialInput.addEventListener("change", () => runAutomaticAnalysis());
  if (authCredentialInput.value.trim()) {
    syncAccessPermissions();
  }
}

if (speedRange) {
  speedRange.addEventListener("input", () => {
    if (speedValue) {
      speedValue.textContent = `${parseFloat(speedRange.value).toFixed(2)}x`;
    }
    updateCostEstimate();
  });
}

if (startPageInput) startPageInput.addEventListener("input", updateCostEstimate);
if (endPageInput) endPageInput.addEventListener("input", updateCostEstimate);
if (genreSelect) genreSelect.addEventListener("change", updateCostEstimate);
if (pronunciationBox) pronunciationBox.addEventListener("input", updateCostEstimate);

function updateProgress(percent, message) {
  if (!statusBox || !progressFill || !statusText) return;
  statusBox.classList.remove("hidden");
  progressFill.style.width = `${percent}%`;
  statusText.textContent = message;
}

function getFileExtension(fileName = "") {
  const idx = fileName.lastIndexOf(".");
  return idx >= 0 ? fileName.slice(idx + 1).toLowerCase() : "";
}

async function extractFromPDF(file) {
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

function resolveZipPath(baseDir, href) {
  const cleanHref = decodeURIComponent((href || "").split("#")[0]);
  if (!cleanHref) return "";
  const baseParts = baseDir ? baseDir.split("/").filter(Boolean) : [];
  for (const part of cleanHref.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") baseParts.pop();
    else baseParts.push(part);
  }
  return baseParts.join("/");
}

function htmlToReadableText(htmlString) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlString, "text/html");
  doc.querySelectorAll("script, style").forEach((el) => el.remove());

  const blocks = [];
  const walker = doc.createTreeWalker(doc.body || doc.documentElement, NodeFilter.SHOW_ELEMENT);
  let node = walker.currentNode;

  while (node) {
    if (/^(P|H[1-6]|LI|BLOCKQUOTE|DIV|SECTION|ARTICLE|PRE|TR)$/i.test(node.tagName)) {
      const txt = (node.textContent || "").replace(/\s+/g, " ").trim();
      if (txt && !node.querySelector("p, div, section, article")) {
        blocks.push(txt);
      }
    }
    node = walker.nextNode();
  }

  if (blocks.length > 0) return blocks.join("\n\n");
  return (doc.body?.textContent || "").replace(/[ \t]+/g, " ").trim();
}

async function extractFromEPUB(file) {
  if (typeof JSZip === "undefined") {
    throw new Error("Biblioteca de leitura EPUB (JSZip) não carregou.");
  }

  updateProgress(8, "Abrindo estrutura do arquivo EPUB...");
  const arrayBuffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(arrayBuffer);

  const containerXml = await zip.file("META-INF/container.xml")?.async("string");
  if (!containerXml) {
    throw new Error("Arquivo EPUB inválido ou sem container.xml.");
  }

  const xmlParser = new DOMParser();
  const containerDoc = xmlParser.parseFromString(containerXml, "application/xml");
  const rootfileEl = containerDoc.querySelector("rootfile");
  const opfPath = rootfileEl?.getAttribute("full-path") || "";
  const opfDir = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/")) : "";

  const opfXml = await zip.file(opfPath)?.async("string");
  if (!opfXml) {
    throw new Error("Não foi possível ler o índice de capítulos (content.opf) do EPUB.");
  }

  const opfDoc = xmlParser.parseFromString(opfXml, "application/xml");
  const manifestItems = {};
  opfDoc.querySelectorAll("manifest > item").forEach((item) => {
    const id = item.getAttribute("id");
    const href = item.getAttribute("href");
    if (id && href) manifestItems[id] = resolveZipPath(opfDir, href);
  });

  const spineRefs = Array.from(opfDoc.querySelectorAll("spine > itemref"))
    .map((ref) => manifestItems[ref.getAttribute("idref")])
    .filter(Boolean);

  const chapters = [];
  for (let i = 0; i < spineRefs.length; i++) {
    updateProgress(
      10 + Math.round(((i + 1) / Math.max(1, spineRefs.length)) * 12),
      `Lendo capítulo ${i + 1} de ${spineRefs.length} do EPUB...`
    );
    const chapterHtml = await zip.file(spineRefs[i])?.async("string");
    if (!chapterHtml) continue;
    const text = htmlToReadableText(chapterHtml);
    if (text.length >= 25) {
      chapters.push(text);
    }
  }

  return chapters.length > 0 ? chapters : [htmlToReadableText(opfXml)];
}

async function extractFromDOCX(file) {
  if (typeof mammoth === "undefined") {
    throw new Error("Biblioteca de leitura DOCX (Mammoth) não carregou.");
  }
  updateProgress(12, "Extraindo texto do documento DOCX...");
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  const text = (result.value || "").trim();
  return text ? [text] : [];
}

async function extractFromPlainText(file) {
  updateProgress(12, "Lendo arquivo de texto...");
  const raw = await file.text();
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const parts = trimmed
    .split(/\n{3,}(?=(?:cap[ií]tulo|chapter|parte|part)\b)/i)
    .map((p) => p.trim())
    .filter(Boolean);

  return parts.length > 1 ? parts : [trimmed];
}

async function extractSegmentsFromFile(file) {
  const ext = getFileExtension(file.name);

  if (ext === "pdf" || file.type === "application/pdf") {
    currentUnitNoun = { singular: "página", plural: "páginas" };
    return extractFromPDF(file);
  }
  if (ext === "epub" || file.type === "application/epub+zip") {
    currentUnitNoun = { singular: "capítulo", plural: "capítulos" };
    return extractFromEPUB(file);
  }
  if (
    ext === "docx" ||
    file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    currentUnitNoun = { singular: "documento", plural: "documentos" };
    return extractFromDOCX(file);
  }
  if (ext === "txt" || ext === "md" || file.type.startsWith("text/")) {
    currentUnitNoun = { singular: "arquivo de texto", plural: "arquivos de texto" };
    return extractFromPlainText(file);
  }

  throw new Error(`Formato ".${ext || "desconhecido"}" não suportado. Use PDF, EPUB, DOCX ou TXT.`);
}

function updateRangeLabelsForFormat() {
  if (!startUnitLabel || !endUnitLabel) return;
  if (currentUnitNoun.singular === "página") {
    startUnitLabel.textContent = "Página inicial (pula sumário/créditos)";
    endUnitLabel.textContent = "Página final";
  } else if (currentUnitNoun.singular === "capítulo") {
    startUnitLabel.textContent = "Capítulo inicial (pula capa/sumário)";
    endUnitLabel.textContent = "Capítulo final";
  } else {
    startUnitLabel.textContent = "Trecho inicial";
    endUnitLabel.textContent = "Trecho final";
  }
}

function stripRunningHeadersAndFooters(pagesSlice) {
  if (currentUnitNoun.singular !== "página" || pagesSlice.length < 4) {
    return pagesSlice.join("\n\n");
  }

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
  if (!cachedSegments.length) return [];
  const total = cachedSegments.length;
  const start = Math.max(1, Math.min(total, parseInt(startPageInput?.value, 10) || 1));
  const end = Math.max(start, Math.min(total, parseInt(endPageInput?.value, 10) || total));
  return cachedSegments.slice(start - 1, end);
}

function parsePronunciationDictionary() {
  const dict = {};
  if (!pronunciationBox) return dict;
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
    .replace(/["«»]/g, '"')
    .replace(/[']/g, "'")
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
  const hasText = cachedSegments.length > 0;
  estimateEmpty.classList.toggle("hidden", hasText);
  estimateBack.classList.toggle("hidden", hasText);
  estimateBox.classList.toggle("hidden", !hasText);
  if (!hasText) return;

  const selectedSlice = getSelectedPagesSlice();
  const mergedWithoutHeaders = stripRunningHeadersAndFooters(selectedSlice);
  const cleaned = cleanText(
    mergedWithoutHeaders,
    parsePronunciationDictionary(),
    genreSelect ? genreSelect.value : "prosa"
  );

  const charCount = cleaned.length;
  const speed = parseFloat(speedRange?.value) || 1.0;

  const totalMinutes = Math.max(1, Math.round(charCount / 900 / speed));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const durationLabel = hours > 0 ? `${hours}h ${mins}min` : `${mins}min`;

  const unitLabel =
    selectedSlice.length === 1 ? currentUnitNoun.singular : currentUnitNoun.plural;

  estimateSummary.textContent = `${selectedSlice.length} ${unitLabel} (${charCount.toLocaleString("pt-BR")} caracteres) • Duração estimada: ~${durationLabel} (${speed.toFixed(2)}x)`;

  estimateList.innerHTML = COST_TIERS.map((tier) => {
    const charsToBill = tier.fixedChars || charCount;
    const usdCost = (charsToBill / 1_000_000) * tier.usdPerMillion;
    const brlFormatted = formatCurrencyBRL(usdCost);

    return `<li>
      <strong>${tier.label}:</strong> ${brlFormatted} <span class="estimate-usd">(US$ ${usdCost.toFixed(3)})</span>
      <br><span class="estimate-free">${tier.freeInfo}</span>
    </li>`;
  }).join("");

}

if (pdfFileInput) {
  pdfFileInput.addEventListener("change", async () => {
    const file = pdfFileInput.files[0];
    analysisRequest?.abort();
    analysisRequest = null;
    analyzedFile = null;
    cachedSegments = [];
    updateCostEstimate();
    pageRangeRow.classList.add("hidden");
    aiPanel.classList.add("hidden");
    resultBox.classList.add("hidden");
    statusBox.classList.add("hidden");
    pronunciationBox.value = "";
    genreSelect.value = "prosa";
    detectedBookInfo.textContent = "";
    if (!file) {
      analysisStatus.textContent = "Selecione um arquivo para começar.";
      syncConvertState();
      return;
    }

    isReading = true;
    pdfFileInput.disabled = true;
    syncConvertState();
    analysisStatus.textContent = "Aguardando a leitura do arquivo…";
    try {
      updateProgress(10, "Lendo arquivo…");
      cachedSegments = await extractSegmentsFromFile(file);

      if (!cachedSegments.length) {
        throw new Error("Não foi possível extrair texto legível deste arquivo.");
      }

      updateRangeLabelsForFormat();

      if (startPageInput) {
        startPageInput.value = 1;
        startPageInput.max = cachedSegments.length;
      }
      if (endPageInput) {
        endPageInput.value = cachedSegments.length;
        endPageInput.max = cachedSegments.length;
      }
      if (pageRangeRow) {
        pageRangeRow.classList.toggle("hidden", cachedSegments.length <= 1);
      }

      if (statusBox) statusBox.classList.add("hidden");
      updateCostEstimate();
    } catch (error) {
      console.error(error);
      updateProgress(0, `Erro ao ler arquivo: ${error.message}`);
      analysisStatus.textContent = "Escolha um arquivo legível para iniciar a análise.";
    } finally {
      isReading = false;
      pdfFileInput.disabled = false;
      syncConvertState();
    }
    if (cachedSegments.length) void runAutomaticAnalysis();
  });
}

function getUtf8ByteLength(str) {
  return new TextEncoder().encode(str).length;
}

function splitByMaxBytes(str, maxBytes) {
  const parts = [];
  let current = "";
  for (const char of str) {
    if (getUtf8ByteLength(current + char) > maxBytes) {
      if (current) parts.push(current.trim());
      current = char;
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function splitTextIntoChunks(text, maxBytes = 2200) {
  const sentences = text.match(/[^.!?]+[.!?]+[\])'"`]*|.+/g) || [text];
  const chunks = [];
  let currentChunk = "";

  for (const sentence of sentences) {
    const trimmedSentence = sentence.trim();
    if (!trimmedSentence) continue;

    const candidate = currentChunk ? `${currentChunk} ${trimmedSentence}` : trimmedSentence;

    if (getUtf8ByteLength(candidate) <= maxBytes) {
      currentChunk = candidate;
    } else {
      if (currentChunk) chunks.push(currentChunk);

      if (getUtf8ByteLength(trimmedSentence) > maxBytes) {
        chunks.push(...splitByMaxBytes(trimmedSentence, maxBytes));
        currentChunk = "";
      } else {
        currentChunk = trimmedSentence;
      }
    }
  }

  if (currentChunk) chunks.push(currentChunk);
  return chunks;
}

async function fetchWithRetry(url, options, retries = 2) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, options);
      if (res.ok) return res;

      const errData = await res.json().catch(() => ({}));
      const message = errData.error?.message || `Erro HTTP ${res.status}`;
      lastError = new Error(message);

      const isTimeout =
        res.status === 504 ||
        res.status === 408 ||
        /DEADLINE_EXCEEDED|timed out/i.test(message);

      if (!isTimeout || attempt === retries) {
        throw lastError;
      }

      await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
    } catch (err) {
      lastError = err;
      if (attempt === retries) throw lastError;
      await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
    }
  }
  throw lastError;
}

async function runAutomaticAnalysis() {
  const file = pdfFileInput.files[0];
  const credential = authCredentialInput.value.trim();
  if (isReading || isConverting || !file || !cachedSegments.length || analyzedFile === file) return;
  if (analysisRequest) {
    analysisRequest.abort();
    analysisRequest = null;
  }
  if (!credential || /^(AIza|sk_)/.test(credential)) {
    analysisStatus.textContent = "A análise automática requer a senha de acesso. Você pode gerar o áudio sem ela se tiver uma chave de API compatível.";
    aiPanel.classList.remove("hidden");
    syncConvertState();
    return;
  }

  const signature = getFileSignature(file);
  const previous = { start: startPageInput.value, genre: genreSelect.value, dictionary: pronunciationBox.value };
  const request = new AbortController();
  analysisRequest = request;
  syncConvertState();
  analysisStatus.textContent = "Analisando o início do texto e as pronúncias…";
  const timer = setTimeout(() => request.abort(), 25000);

  try {
    let analysis = analysisCache.get(signature);
    if (!analysis) {
      const prefix = currentUnitNoun.singular.toUpperCase();
      const sampleText = cachedSegments.slice(0, 15)
        .map((content, idx) => `[${prefix} ${idx + 1}]\n${content}`)
        .join("\n\n").normalize("NFKC").trim().slice(0, 12000);
      const response = await fetch(PROXY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Access-Code": credential },
        body: JSON.stringify({ action: "analyze", fileName: file.name, sampleText }),
        signal: request.signal,
      });
      if (!response.ok) throw new Error(`Erro HTTP ${response.status}`);
      analysis = await response.json();
    }
    if (analysisRequest !== request || pdfFileInput.files[0] !== file) return;
    analysisCache.set(signature, analysis);
    analyzedFile = file;
    const terms = applyAnalysisResult(analysis, file.name, previous);
    analysisStatus.textContent = `Análise concluída: ${terms} ${terms === 1 ? "sugestão" : "sugestões"} de pronúncia. Revise os ajustes antes de gerar, se quiser.`;
  } catch (error) {
    if (analysisRequest !== request) return;
    analysisStatus.textContent = "Não foi possível concluir a análise. Você ainda pode ajustar a leitura e gerar o áudio normalmente.";
    aiPanel.classList.remove("hidden");
  } finally {
    clearTimeout(timer);
    if (analysisRequest === request) {
      analysisRequest = null;
      syncConvertState();
    }
  }
}

async function synthesizeChunk(text, credential, provider, voiceId, speakingRate) {
  if (provider === "azure") {
    const response = await fetchWithRetry(PROXY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Access-Code": credential,
      },
      body: JSON.stringify({
        action: "synthesize_azure",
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

  const response = await fetchWithRetry(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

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

if (convertBtn) {
  convertBtn.addEventListener("click", async () => {
    const credential = authCredentialInput?.value.trim() || "";
    const file = pdfFileInput?.files[0];
    const provider = providerSelect?.value || "google";

    if (!credential) {
      alert("Por favor, insira a senha de acesso.");
      return;
    }
    if (!file) {
      alert("Por favor, selecione um arquivo de texto ou documento.");
      return;
    }
    if (!allowedProviders.includes(provider)) {
      alert("Sua senha de acesso não permite usar este provedor de voz.");
      return;
    }

    if (isReading || analysisRequest || isConverting) return;
    isConverting = true;
    pdfFileInput.disabled = true;
    syncConvertState();
    if (resultBox) resultBox.classList.add("hidden");

    try {
      updateProgress(5, "Extraindo intervalo selecionado...");
      if (!cachedSegments.length) {
        cachedSegments = await extractSegmentsFromFile(file);
      }

      const selectedSlice = getSelectedPagesSlice();
      const withoutHeaders = stripRunningHeadersAndFooters(selectedSlice);

      updateProgress(18, "Limpando caracteres, ajustando prosódia e aplicando pronúncias...");
      const customDict = parsePronunciationDictionary();
      const cleaned = cleanText(withoutHeaders, customDict, genreSelect ? genreSelect.value : "prosa");

      if (!cleaned) {
        throw new Error("Não foi possível extrair texto legível do intervalo selecionado.");
      }

      const maxChunkSize = provider === "elevenlabs" ? 2500 : provider === "azure" ? 2000 : 2200;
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
          voiceSelect?.value || "pt-BR-Neural2-B",
          speedRange?.value || "1.0"
        );
        audioBuffers.push(audioBytes);
      }

      updateProgress(98, "Unindo faixas de áudio...");
      const finalBlob = mergeAudioBuffers(audioBuffers);
      const audioUrl = URL.createObjectURL(finalBlob);

      const baseName = file.name.replace(/\.(pdf|epub|docx|txt|md)$/i, "");
      const selectedOption = voiceSelect?.options?.[voiceSelect.selectedIndex];
      const voiceTag = selectedOption?.dataset?.filetag || (voiceSelect?.value || "Voz").replace(/[^a-zA-Z0-9_-]/g, "_");
      const speedVal = (parseFloat(speedRange?.value) || 1.0).toFixed(2);
      const speedSuffix = speedVal !== "1.00" ? `_${speedVal}x` : "";

      if (audioPlayer) audioPlayer.src = audioUrl;
      if (downloadBtn) {
        downloadBtn.href = audioUrl;
        downloadBtn.download = `${baseName}_${voiceTag}${speedSuffix}.mp3`;
      }

      updateProgress(100, "Conversão concluída com sucesso!");
      if (resultBox) resultBox.classList.remove("hidden");
    } catch (error) {
      console.error(error);
      updateProgress(0, `Erro: ${error.message}`);
      alert(`Falha na conversão: ${error.message}`);
    } finally {
      isConverting = false;
      pdfFileInput.disabled = false;
      syncConvertState();
    }
  });
}
