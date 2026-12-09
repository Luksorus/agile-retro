export async function prepareAvatar(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Выберите PNG, JPEG или WebP');
  if (file.size > 5 * 1024 * 1024) throw new Error('Выберите изображение размером до 5 МБ');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image(); image.src = url;
    await image.decode().catch(() => { throw new Error('Не удалось открыть изображение'); });
    if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth > 8192 || image.naturalHeight > 8192) throw new Error('Выберите изображение до 8192 × 8192 пикселей');
    const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 160;
    const context = canvas.getContext('2d'); if (!context) throw new Error('Не удалось подготовить аватар');
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, 160, 160);
    const result = canvas.toDataURL('image/png');
    if (result.length > 174786) throw new Error('Не удалось уменьшить изображение. Выберите другое');
    return result;
  } finally { URL.revokeObjectURL(url); }
}
