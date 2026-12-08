const LIMIT = 2_000_000;

export async function prepareImage(file) {
  if (!/^image\/(jpeg|png|webp|gif|heic|heif|avif)$/.test(file.type)) {
    throw new Error('Choose a supported image, such as a JPEG, PNG or WebP.');
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This browser couldn’t open that image. Try saving it as JPEG or PNG first.');
  }
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    let scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    for (let attempt = 0; attempt < 8; attempt++, scale *= 0.75) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
      if (blob?.type === 'image/jpeg' && blob.size <= LIMIT) return blob;
    }
    throw new Error('The image couldn’t be resized to 2 MB.');
  } finally {
    bitmap.close();
  }
}
