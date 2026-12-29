// Keeps a choice for the next visit. A full or refused storage only forgets it: what was chosen
// must still work now.
export function remember(key, value) {
  try {
    localStorage[key] = value
  } catch (error) {
    console.warn('not saved', key, error)
  }
}
