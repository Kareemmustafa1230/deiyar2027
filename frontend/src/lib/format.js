/** Guest count with correct Arabic plural forms. */
export const guestsLabel = (count, ar, num = String) => {
  if (!ar) return `${count} ${count === 1 ? 'guest' : 'guests'}`
  if (count === 1) return 'ضيف واحد'
  if (count === 2) return 'ضيفين'
  return `${num(count)} ${count <= 10 ? 'ضيوف' : 'ضيف'}`
}
