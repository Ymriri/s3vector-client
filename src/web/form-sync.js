export function applySelectedIndexToForms(selection, forms) {
  for (const form of forms) {
    if (form.elements.bucket && selection.bucket) {
      form.elements.bucket.value = selection.bucket;
    }
    if (form.elements.index) {
      form.elements.index.value = selection.name;
    }
    if (form.elements.dimension && selection.dimension) {
      form.elements.dimension.value = selection.dimension;
    }
  }
}
