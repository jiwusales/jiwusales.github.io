import {drawCollage, findCollageLayer, layerBounds, layoutCollageImages} from './collage-render.js?v=20261209-background-1';
import {withPngResolution} from './png-resolution.js?v=20261209-300dpi-1';

const $ = id => document.getElementById(id);
const canvas = $('previewCanvas');
const context = canvas.getContext('2d');
const paper = $('paper');
const outline = $('layerOutline');
const resizeHandles = [...outline.querySelectorAll('[data-resize-corner]')];
const status = $('previewStatus');
const sizeButtons = [...document.querySelectorAll('[data-preset]')];
const textFields = {
 textValue: 'text', textFont: 'font', textSize: 'size',
 textFill: 'fill', textStroke: 'stroke', textStrokeWidth: 'strokeWidth'
};
const mutations = [
 'addImagesBtn', 'createImages', 'canvasEmpty', 'addTextBtn', 'addBackgroundBtn', 'backgroundFill', 'applySize',
 'canvasWidth', 'canvasHeight', 'imageWidth', ...Object.keys(textFields)
];
const maxSide = 4096;
const maxUploadBytes = 10 * 1024 * 1024;
const layers = [];
let background = null;
let selected = null;
let drag = null;
let busy = false;
let removalModule;
let uploadedUrl = '';

function canEdit() {
 return window.jiwuTools?.authenticated && !busy;
}

function layerMovementLimits(layer) {
 if (layer.kind !== 'image') return {
  minX: Math.min(0, layer.x), maxX: Math.max(canvas.width, layer.x),
  minY: Math.min(0, layer.y), maxY: Math.max(canvas.height, layer.y)
 };
 const bounds = layerBounds(context, layer);
 const rect = canvas.getBoundingClientRect();
 const grabX = Math.min(bounds.width, canvas.width, 64 * canvas.width / (rect.width || canvas.width));
 const grabY = Math.min(bounds.height, canvas.height, 64 * canvas.height / (rect.height || canvas.height));
 return {
  minX: layer.x - bounds.x - bounds.width + grabX,
  maxX: layer.x - bounds.x + canvas.width - grabX,
  minY: layer.y - bounds.y - bounds.height + grabY,
  maxY: layer.y - bounds.y + canvas.height - grabY
 };
}

function keepLayerReachable(layer) {
 const limits = layerMovementLimits(layer);
 layer.x = Math.max(limits.minX, Math.min(limits.maxX, layer.x));
 layer.y = Math.max(limits.minY, Math.min(limits.maxY, layer.y));
}

function report(message) {
 status.textContent = message;
}

function updateUploadResult() {
 $('uploadResult').hidden = !uploadedUrl;
 const link = $('createdUrl');
 link.hidden = !uploadedUrl;
 link.textContent = uploadedUrl;
 if (uploadedUrl) link.href = uploadedUrl;
 else link.removeAttribute('href');
 $('copyCreatedUrl').hidden = !uploadedUrl;
 $('copyCreatedUrl').disabled = busy || !uploadedUrl;
}

function invalidateUpload() {
 if (uploadedUrl) {
  uploadedUrl = '';
  updateUploadResult();
  report('');
 }
}

function renderControls() {
 const disabled = !canEdit();
 const selectedIndex = layers.indexOf(selected);
 const imageSelected = selected?.kind === 'image';
 for (const id of mutations) $(id).disabled = disabled;
 for (const button of sizeButtons) button.disabled = disabled;
 for (const button of $('layerList').children) button.disabled = disabled;
 for (const handle of resizeHandles) {
  handle.hidden = disabled || !imageSelected;
  handle.disabled = disabled || !imageSelected;
 }
 $('forwardLayer').disabled = disabled || selectedIndex < 0 || selectedIndex === layers.length - 1;
 $('backLayer').disabled = disabled || selectedIndex <= 0;
 $('removeLayer').disabled = disabled || !selected;
 $('arrangeBtn').disabled = disabled || !layers.some(layer => layer.kind === 'image');
 $('cutAllBtn').disabled = disabled || !layers.some(layer => layer.kind === 'image' && !layer.cut);
 $('cutImage').disabled = disabled || !imageSelected || selected.cut;
 $('restoreImage').disabled = disabled || !imageSelected || !selected.cut;
 $('uploadPreviewBtn').disabled = disabled || !(background || layers.some(layer => layer.kind === 'image' || layer.text.trim()));
 $('canvasEmpty').hidden = Boolean(background) || layers.length > 0;
 updateUploadResult();
}

function redraw() {
 drawCollage(context, layers, background?.fill);
 outline.classList.toggle('image-outline', selected?.kind === 'image');
 outline.hidden = !selected || selected.kind === 'background';
 if (outline.hidden) return;
 let bounds = layerBounds(context, selected);
 if (selected.kind === 'image') {
  const rect = canvas.getBoundingClientRect();
  const insetX = Math.min(canvas.width / 4, 14 * canvas.width / (rect.width || canvas.width));
  const insetY = Math.min(canvas.height / 4, 14 * canvas.height / (rect.height || canvas.height));
  const controlSpan = (start, end, extent, inset, cssExtent) => {
   const first = Math.max(inset, Math.min(extent - inset, start));
   const last = Math.max(first, Math.min(extent - inset, end));
   const size = Math.min(extent - 2 * inset, Math.max(last - first, 64 * extent / (cssExtent || extent)));
   const position = Math.max(inset, Math.min(extent - inset - size, (first + last - size) / 2));
   return {position, size};
  };
  const horizontal = controlSpan(bounds.x, bounds.x + bounds.width, canvas.width, insetX, rect.width);
  const vertical = controlSpan(bounds.y, bounds.y + bounds.height, canvas.height, insetY, rect.height);
  bounds = {x: horizontal.position, y: vertical.position, width: horizontal.size, height: vertical.size};
 }
 Object.assign(outline.style, {
  left: 100 * bounds.x / canvas.width + '%',
  top: 100 * bounds.y / canvas.height + '%',
  width: 100 * bounds.width / canvas.width + '%',
  height: 100 * bounds.height / canvas.height + '%'
 });
}

function renderLayers() {
 const visibleLayers = layers.slice().reverse();
 if (background) visibleLayers.push(background);
 $('layerList').replaceChildren(...visibleLayers.map(layer => {
  const button = document.createElement('button');
  const icon = document.createElement('span');
  const label = document.createElement('span');
  button.type = 'button';
  button.setAttribute('aria-pressed', String(layer === selected));
  icon.className = 'layer-icon';
  icon.setAttribute('aria-hidden', 'true');
  if (layer.kind === 'text') icon.textContent = 'T';
  else if (layer.kind === 'background') icon.style.backgroundColor = layer.fill;
  else icon.append(Object.assign(new Image(), {src: layer.thumbnail, alt: ''}));
  label.className = 'layer-name';
  label.textContent = layer.kind === 'text' ? layer.text.trim().split('\n')[0] || '文字' : layer.name;
  label.title = label.textContent;
  button.append(icon, label);
  button.onclick = () => selectLayer(layer);
  return button;
 }));
}

function selectLayer(layer) {
 selected = layer;
 $('textSettings').hidden = layer?.kind !== 'text';
 $('imageSettings').hidden = layer?.kind !== 'image';
 $('backgroundSettings').hidden = layer?.kind !== 'background';
 if (layer?.kind === 'text') {
  for (const [id, key] of Object.entries(textFields)) $(id).value = layer[key];
 } else if (layer?.kind === 'image') {
  $('imageWidth').value = Math.max(1, Math.round(layer.width));
 } else if (layer?.kind === 'background') {
  $('backgroundFill').value = layer.fill;
 }
 renderLayers();
 renderControls();
 redraw();
}

function setBusy(value) {
 busy = value;
 if (busy) drag = null;
 renderControls();
}

function resizeCanvas(width, height) {
 if (!Number.isInteger(width) || !Number.isInteger(height) ||
     width < 1 || height < 1 || width > maxSide || height > maxSide) {
  report('請輸入 1 至 4096 px 的整數尺寸');
  return;
 }
 const scaleX = width / canvas.width;
 const scaleY = height / canvas.height;
 const scale = Math.min(scaleX, scaleY);
 for (const layer of layers) {
  layer.x *= scaleX;
  layer.y *= scaleY;
  if (layer.kind === 'image') layer.width = Math.max(1, Math.min(maxSide, layer.width * scale));
  else {
   layer.size = Math.max(8, Math.min(512, Math.round(layer.size * scale)));
   layer.strokeWidth = Math.min(50, Math.round(layer.strokeWidth * scale));
  }
 }
 if (width !== canvas.width || height !== canvas.height) invalidateUpload();
 canvas.width = width;
 canvas.height = height;
 paper.style.setProperty('--paper-ratio', width / height);
 for (const layer of layers) {
  if (layer.kind === 'image') keepLayerReachable(layer);
 }
 $('canvasWidth').value = width;
 $('canvasHeight').value = height;
 $('canvasSizeReadout').textContent = width + ' × ' + height + ' px · 300 DPI';
 if (!uploadedUrl) report('');
 selectLayer(selected);
}

for (const button of sizeButtons) {
 button.onclick = () => {
  if (!canEdit()) return;
  for (const option of sizeButtons) option.setAttribute('aria-pressed', String(option === button));
  const custom = button.dataset.preset === 'custom';
  $('customSize').hidden = !custom;
  if (!custom) resizeCanvas(...button.dataset.preset.split('x').map(Number));
 };
}

function applyCustomSize(event) {
 event?.preventDefault();
 if (canEdit()) resizeCanvas($('canvasWidth').valueAsNumber, $('canvasHeight').valueAsNumber);
}
$('applySize').onclick = applyCustomSize;
for (const id of ['canvasWidth', 'canvasHeight']) {
 $(id).onkeydown = event => {
  if (event.key === 'Enter') applyCustomSize(event);
 };
}

for (const [id, key] of Object.entries(textFields)) {
 const field = $(id);
 field.addEventListener(key === 'font' ? 'change' : 'input', () => {
  if (!canEdit() || selected?.kind !== 'text') return;
  const value = field.type === 'number' ? field.valueAsNumber : field.value;
  if (field.type === 'number' && (!Number.isInteger(value) || value < +field.min || value > +field.max)) return;
  if (selected[key] === value) return;
  selected[key] = value;
  invalidateUpload();
  if (key === 'text') renderLayers();
  renderControls();
  redraw();
 });
 if (field.type === 'number') {
  field.onchange = () => {
   if (selected?.kind === 'text') field.value = selected[key];
  };
 }
}
$('imageWidth').oninput = event => {
 if (!canEdit() || selected?.kind !== 'image') return;
 const value = event.currentTarget.valueAsNumber;
 if (!Number.isInteger(value) || value < 1 || value > maxSide || selected.width === value) return;
 selected.width = value;
 keepLayerReachable(selected);
 invalidateUpload();
 redraw();
};
$('imageWidth').onchange = event => {
 if (selected?.kind === 'image') event.currentTarget.value = Math.max(1, Math.round(selected.width));
};

$('addTextBtn').onclick = () => {
 if (!canEdit()) return;
 const layer = {
  kind: 'text', text: '新增文字', font: 'sans', size: Math.max(8, Math.min(64, Math.round(canvas.height / 5))),
  fill: '#5d4a3a', stroke: '#fff6eb', strokeWidth: Math.min(8, Math.round(canvas.height / 30)),
  x: canvas.width / 2, y: canvas.height / 2
 };
 layers.push(layer);
 invalidateUpload();
 selectLayer(layer);
 $('textValue').focus();
 $('textValue').select();
};

$('addBackgroundBtn').onclick = () => {
 if (!canEdit()) return;
 if (!background) {
  background = {kind: 'background', name: '底色', fill: '#ffffff'};
  invalidateUpload();
 }
 selectLayer(background);
 $('backgroundFill').focus();
};
$('backgroundFill').oninput = event => {
 if (!canEdit() || selected !== background || !background) return;
 const fill = event.currentTarget.value;
 if (background.fill === fill) return;
 background.fill = fill;
 invalidateUpload();
 renderLayers();
 redraw();
};

$('removeLayer').onclick = () => {
 if (!canEdit() || !selected) return;
 if (selected === background) {
  background = null;
  invalidateUpload();
  selectLayer(layers.at(-1) || null);
  return;
 }
 const index = layers.indexOf(selected);
 layers.splice(index, 1);
 invalidateUpload();
 selectLayer(layers[Math.min(index, layers.length - 1)] || background);
};

function moveLayer(offset) {
 if (!canEdit()) return;
 const index = layers.indexOf(selected);
 const next = index + offset;
 if (index < 0 || next < 0 || next >= layers.length) return;
 [layers[index], layers[next]] = [layers[next], layers[index]];
 invalidateUpload();
 selectLayer(selected);
}
$('forwardLayer').onclick = () => moveLayer(1);
$('backLayer').onclick = () => moveLayer(-1);
$('arrangeBtn').onclick = () => {
 if (!canEdit()) return;
 layoutCollageImages(layers, canvas.width, canvas.height);
 invalidateUpload();
 selectLayer(selected);
};

function rasterize(image, limit) {
 const width = image.naturalWidth || image.width;
 const height = image.naturalHeight || image.height;
 const scale = Math.min(1, limit / Math.max(width, height));
 const raster = document.createElement('canvas');
 raster.width = Math.max(1, Math.round(width * scale));
 raster.height = Math.max(1, Math.round(height * scale));
 const rasterContext = raster.getContext('2d');
 rasterContext.imageSmoothingQuality = 'high';
 rasterContext.drawImage(image, 0, 0, raster.width, raster.height);
 return raster;
}

async function readImage(blob) {
 const url = URL.createObjectURL(blob);
 try {
  const image = new Image();
  image.src = url;
  await image.decode();
  if (!image.naturalWidth || !image.naturalHeight) throw Error('無法讀取圖片');
  return image;
 } finally {
  URL.revokeObjectURL(url);
 }
}

function thumbnail(image) {
 return rasterize(image, 64).toDataURL('image/png');
}

async function addImages(files) {
 if (!canEdit() || !files.length) return;
 setBusy(true);
 report('讀取圖片中…');
 const added = [];
 try {
  for (const file of files) {
   try {
    if (file.type && !file.type.startsWith('image/')) continue;
    const decoded = await readImage(file);
    const original = Math.max(decoded.naturalWidth, decoded.naturalHeight) > maxSide
     ? rasterize(decoded, maxSide) : decoded;
    added.push({
     kind: 'image', original, image: original, thumbnail: thumbnail(original),
     name: file.name || '貼上的圖片', width: 1, x: 0, y: 0, cut: false
    });
   } catch {
    // Keep the readable files in the same batch.
   }
  }
  if (added.length) {
   layoutCollageImages(added, canvas.width, canvas.height);
   layers.push(...added);
   invalidateUpload();
   selectLayer(added.at(-1));
  }
  const failed = files.length - added.length;
  if (!added.length) report('❌ 無法讀取這些圖片');
  else report(failed ? '已加入 ' + added.length + ' 張圖片，有 ' + failed + ' 張無法讀取' : '');
 } finally {
  setBusy(false);
 }
}

function pickImages() {
 if (canEdit()) $('createImages').click();
}
$('canvasEmpty').onclick = $('addImagesBtn').onclick = pickImages;
$('createImages').onchange = event => {
 const input = event.currentTarget;
 const files = Array.from(input.files);
 input.value = '';
 void addImages(files);
};
$('stageShell').ondragover = event => {
 if (canEdit() && event.dataTransfer.types.includes('Files')) {
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
 }
};
$('stageShell').ondrop = event => {
 event.preventDefault();
 void addImages(Array.from(event.dataTransfer.files));
};
document.addEventListener('paste', event => {
 if (!canEdit() || event.target.closest?.('input, textarea, [contenteditable]')) return;
 const files = Array.from(event.clipboardData?.files || []).filter(file => file.type.startsWith('image/'));
 if (!files.length) return;
 event.preventDefault();
 void addImages(files);
});

function pngBlob(source) {
 return new Promise((resolve, reject) => {
  source.toBlob(blob => {
   if (blob) resolve(blob);
   else reject(Error('無法產生 PNG，請試著縮小尺寸'));
  }, 'image/png');
 });
}

function loadRemoval() {
 removalModule ??= import('https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm')
  .catch(error => {
   removalModule = undefined;
   throw error;
  });
 return removalModule;
}

async function cutImages(targets) {
 if (!canEdit() || !targets.length) return;
 setBusy(true);
 report('載入去背工具中…');
 let completed = 0;
 try {
  const {removeBackground} = await loadRemoval();
  for (const [index, layer] of targets.entries()) {
   report('去背中 ' + (index + 1) + ' / ' + targets.length + '…');
   try {
    const source = await pngBlob(rasterize(layer.original, maxSide));
    const result = await removeBackground(source, {model: 'small', output: {format: 'image/png', quality: 1}});
    const image = await readImage(result);
    const preview = thumbnail(image);
    invalidateUpload();
    layer.image = image;
    layer.thumbnail = preview;
    layer.cut = true;
    completed++;
    selectLayer(selected);
   } catch {
    // A failed image keeps its original and can be retried.
   }
  }
  const failed = targets.length - completed;
  if (!failed) report('✔ 已完成 ' + completed + ' 張圖片去背');
  else if (completed) report('已完成 ' + completed + ' 張去背，有 ' + failed + ' 張去背失敗');
  else report('❌ 去背失敗，請再試一次');
 } catch {
  report('❌ 去背工具載入失敗，請再試一次');
 } finally {
  setBusy(false);
 }
}
$('cutAllBtn').onclick = () => cutImages(layers.filter(layer => layer.kind === 'image' && !layer.cut));
$('cutImage').onclick = () => {
 if (selected?.kind === 'image' && !selected.cut) return cutImages([selected]);
};
$('restoreImage').onclick = () => {
 if (!canEdit() || selected?.kind !== 'image' || !selected.cut) return;
 selected.image = selected.original;
 selected.thumbnail = thumbnail(selected.original);
 selected.cut = false;
 invalidateUpload();
 selectLayer(selected);
 report('✔ 已還原原圖');
};

function dataUrl(blob) {
 return new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(Error('無法讀取成品 PNG'));
  reader.readAsDataURL(blob);
 });
}

$('uploadPreviewBtn').onclick = async () => {
 if (!canEdit() || $('uploadPreviewBtn').disabled || window.jiwuTools.busy) return;
 setBusy(true);
 report('上傳圖庫中…');
 try {
  const blob = await withPngResolution(await pngBlob(canvas));
  if (blob.size > maxUploadBytes) throw Error('PNG 超過圖庫的 10 MB 上限，請縮小畫布尺寸');
  const result = await window.jiwuTools.request('/upload', {dataUrl: await dataUrl(blob)});
  const url = new URL(result.url);
  if (!['https:', 'http:'].includes(url.protocol)) throw Error('圖庫未回傳有效網址');
  uploadedUrl = url.href;
  report('✔ 已上傳圖庫');
 } catch (error) {
  report('❌ ' + (error.message || '上傳圖庫失敗，請再試一次'));
 } finally {
  setBusy(false);
 }
};
$('copyCreatedUrl').onclick = async () => {
 if (!uploadedUrl || busy) return;
 try {
  await navigator.clipboard.writeText(uploadedUrl);
  report('✔ 已複製圖片網址');
 } catch {
  report('無法自動複製，請選取網址複製');
 }
};

function canvasPoint(event) {
 const rect = canvas.getBoundingClientRect();
 return {
  x: (event.clientX - rect.left) * canvas.width / rect.width,
  y: (event.clientY - rect.top) * canvas.height / rect.height
 };
}

function startLayerMove(event) {
 if (!canEdit() || event.button !== 0 || !event.isPrimary || drag) return;
 const point = canvasPoint(event);
 const layer = findCollageLayer(context, layers, point.x, point.y) ||
  (event.currentTarget === outline && selected?.kind === 'image' ? selected : null);
 selectLayer(layer || background);
 if (!layer) return;
 const limits = layerMovementLimits(layer);
 drag = {
  id: event.pointerId, type: 'move', layer, dx: layer.x - point.x, dy: layer.y - point.y,
  minX: Math.min(limits.minX, layer.x), maxX: Math.max(limits.maxX, layer.x),
  minY: Math.min(limits.minY, layer.y), maxY: Math.max(limits.maxY, layer.y)
 };
 event.currentTarget.setPointerCapture(event.pointerId);
}
function continueDrag(event) {
 if (!drag || event.pointerId !== drag.id || selected !== drag.layer || !canEdit()) return;
 const point = canvasPoint(event);
 if (drag.type === 'resize') {
  const dx = point.x - drag.start.x, dy = point.y - drag.start.y;
  // Project onto the dragged edge or diagonal while keeping the image aspect ratio.
  const width = Math.max(1, Math.min(maxSide, drag.width +
   (drag.sx * dx + drag.sy * dy / drag.aspect) / (drag.sx ** 2 + drag.sy ** 2 / drag.aspect ** 2)));
  if (width === selected.width) return;
  selected.width = width;
  selected.x = drag.anchor.x + drag.sx * width / 2;
  selected.y = drag.anchor.y + drag.sy * width / drag.aspect / 2;
  keepLayerReachable(selected);
  $('imageWidth').value = Math.max(1, Math.round(width));
  invalidateUpload();
  redraw();
  return;
 }
 const x = Math.max(drag.minX, Math.min(drag.maxX, point.x + drag.dx));
 const y = Math.max(drag.minY, Math.min(drag.maxY, point.y + drag.dy));
 if (x === selected.x && y === selected.y) return;
 selected.x = x;
 selected.y = y;
 invalidateUpload();
 redraw();
}
function finishDrag(event) {
 if (drag?.id === event.pointerId) drag = null;
}
for (const surface of [canvas, outline]) {
 surface.onpointerdown = startLayerMove;
 surface.onpointermove = continueDrag;
 surface.onpointerup = surface.onpointercancel = surface.onlostpointercapture = finishDrag;
}

for (const handle of resizeHandles) {
 handle.onpointerdown = event => {
  if (!canEdit() || selected?.kind !== 'image' || event.button !== 0 || !event.isPrimary || drag) return;
  event.preventDefault();
  event.stopPropagation();
  const bounds = layerBounds(context, selected);
  const position = handle.dataset.resizeCorner;
  const sx = position.includes('e') ? 1 : position.includes('w') ? -1 : 0;
  const sy = position.includes('s') ? 1 : position.includes('n') ? -1 : 0;
  drag = {
   id: event.pointerId, type: 'resize', layer: selected, start: canvasPoint(event),
   width: bounds.width, aspect: bounds.width / bounds.height, sx, sy,
   anchor: {x: selected.x - sx * bounds.width / 2, y: selected.y - sy * bounds.height / 2}
  };
  handle.setPointerCapture(event.pointerId);
 };
 handle.onpointermove = continueDrag;
 handle.onpointerup = handle.onpointercancel = handle.onlostpointercapture = finishDrag;
}

new ResizeObserver(redraw).observe(canvas);
window.addEventListener('tools-ready', renderControls);
$('logout').addEventListener('click', renderControls);
selectLayer(null);

