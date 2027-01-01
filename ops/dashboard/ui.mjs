export const $ = (id) => document.getElementById(id);
export const time = (date) =>
  new Date(date).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
export const count = (value) => Number(value).toLocaleString();
export const make = (tag, text) => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
};
export function message(text, error = false) {
  $('message').textContent = text;
  $('message').classList.toggle('error', error);
}
