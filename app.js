const dropZone = document.querySelector("#dropZone");
const fileInput = document.querySelector("#fileInput");
const fileList = document.querySelector("#fileList");
const statusText = document.querySelector("#statusText");
const clearButton = document.querySelector("#clearButton");
const downloadAllButton = document.querySelector("#downloadAllButton");
const targetSizeInput = document.querySelector("#targetSize");
const maxSideInput = document.querySelector("#maxSide");
const outputTypeInput = document.querySelector("#outputType");
const template = document.querySelector("#fileItemTemplate");

const processedFiles = [];
const MIN_QUALITY = 0.5;

dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropZone.classList.add("is-dragging");
});

dropZone.addEventListener("dragleave", () => {
  dropZone.classList.remove("is-dragging");
});

dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropZone.classList.remove("is-dragging");
  handleFiles(event.dataTransfer.files);
});

fileInput.addEventListener("change", () => {
  handleFiles(fileInput.files);
  fileInput.value = "";
});

clearButton.addEventListener("click", () => {
  processedFiles.forEach((item) => URL.revokeObjectURL(item.url));
  processedFiles.length = 0;
  fileList.replaceChildren();
  updateStatus();
});

downloadAllButton.addEventListener("click", () => {
  processedFiles.forEach((item, index) => {
    setTimeout(() => {
      const link = document.createElement("a");
      link.href = item.url;
      link.download = item.name;
      link.click();
    }, index * 120);
  });
});

async function handleFiles(fileSource) {
  const files = [...fileSource].filter((file) => file.type.startsWith("image/"));

  if (files.length === 0) {
    statusText.textContent = "画像ファイルを選択してください";
    return;
  }

  statusText.textContent = `${files.length}件を処理中...`;

  for (const file of files) {
    await resizeFile(file);
  }

  updateStatus();
}

async function resizeFile(file) {
  const row = template.content.firstElementChild.cloneNode(true);
  const preview = row.querySelector(".preview");
  const name = row.querySelector(".file-name");
  const detail = row.querySelector(".file-detail");
  const error = row.querySelector(".file-error");
  const download = row.querySelector(".download-button");
  const outputType = outputTypeInput.value;
  const targetBytes = Number(targetSizeInput.value);

  name.textContent = getOutputName(file.name, outputType);
  detail.textContent = `${formatBytes(file.size)} / 処理中`;
  download.setAttribute("aria-disabled", "true");
  download.removeAttribute("href");
  fileList.prepend(row);

  try {
    const imageUrl = URL.createObjectURL(file);
    const image = await loadImage(imageUrl);
    URL.revokeObjectURL(imageUrl);

    const result = await compressImage(image, outputType, targetBytes);
    const resultUrl = URL.createObjectURL(result.blob);
    const resultName = getOutputName(file.name, outputType);

    processedFiles.push({ name: resultName, url: resultUrl });

    preview.src = resultUrl;
    preview.alt = `${resultName} のプレビュー`;
    detail.textContent = [
      `${image.naturalWidth}x${image.naturalHeight}px → ${result.width}x${result.height}px`,
      `${formatBytes(file.size)} → ${formatBytes(result.blob.size)}`,
      `品質 ${Math.round(result.quality * 100)}%`,
    ].join(" / ");
    download.href = resultUrl;
    download.download = resultName;
    download.removeAttribute("aria-disabled");
  } catch (err) {
    detail.textContent = `${formatBytes(file.size)} / 処理失敗`;
    error.hidden = false;
    error.textContent = err.message || "この画像は処理できませんでした";
  }
}

async function compressImage(image, type, targetBytes) {
  const selectedMaxSide = Number(maxSideInput.value);
  let width = image.naturalWidth;
  let height = image.naturalHeight;

  if (selectedMaxSide > 0) {
    const ratio = Math.min(1, selectedMaxSide / Math.max(width, height));
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  for (let scaleStep = 0; scaleStep < 14; scaleStep += 1) {
    const canvas = drawToCanvas(image, width, height);
    const best = await findBestQuality(canvas, type, targetBytes);

    if (best.blob.size <= targetBytes || width <= 320 || height <= 320) {
      return { ...best, width, height };
    }

    const scale = Math.sqrt(targetBytes / best.blob.size) * 0.92;
    width = Math.max(320, Math.round(width * Math.max(0.55, Math.min(0.9, scale))));
    height = Math.max(320, Math.round(height * Math.max(0.55, Math.min(0.9, scale))));
  }

  throw new Error("2MB以下にできませんでした");
}

async function findBestQuality(canvas, type, targetBytes) {
  let low = MIN_QUALITY;
  let high = 0.95;
  let bestUnderTarget = null;
  let smallest = null;

  for (let i = 0; i < 8; i += 1) {
    const quality = (low + high) / 2;
    const blob = await canvasToBlob(canvas, type, quality);
    const candidate = { blob, quality };

    if (!smallest || blob.size < smallest.blob.size) {
      smallest = candidate;
    }

    if (blob.size <= targetBytes) {
      bestUnderTarget = candidate;
      low = quality;
    } else {
      high = quality;
    }
  }

  return bestUnderTarget || smallest;
}

function drawToCanvas(image, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  return canvas;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("画像を読み込めませんでした"));
    image.src = src;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("画像変換に失敗しました"));
      }
    }, type, quality);
  });
}

function getOutputName(fileName, type) {
  const baseName = fileName.replace(/\.[^.]+$/, "") || "resized-image";
  const extension = type === "image/webp" ? "webp" : "jpg";
  return `${baseName}-2mb.${extension}`;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function updateStatus() {
  const count = processedFiles.length;
  statusText.textContent = count === 0 ? "JPG / PNG / WebP / GIF / BMP に対応" : `${count}件を保存できます`;
  clearButton.disabled = count === 0;
  downloadAllButton.disabled = count === 0;
}
