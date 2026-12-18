// 글꼴은 기기 기본 이모티콘(윈도우: Segoe UI Emoji)을 그대로 쓴다
const G = {
  표정: '😀 😄 😁 😂 🤣 😊 🙂 😉 😍 🥰 😘 😎 🤩 🤓 🧐 🤔 🤨 😐 😅 😓 😴 🥱 😪 😵 🤯 😱 😨 😢 😭 😤 😡 🥺 😇 🤗 🤭 🤫 🙄 😮 🥳 🤒 🤕 😷',
  손짓: '👍 👎 👌 ✌️ 🤞 🤟 👏 🙌 🙏 👋 ✋ 🤚 ☝️ 👆 👇 👈 👉 👊 ✊ 💪 ✍️ 🤝 🫶 🙋 🙆 🙅 🤷 🙇 💁 🧑‍🎓 🧑‍🏫 👥',
  공부: '📚 📖 📕 📗 📘 📙 📓 📒 📝 ✏️ 🖊️ 🖍️ 📌 📍 📎 🔖 📏 📐 ✂️ 📁 🗂️ 📅 ⏰ ⏳ 💻 🖥️ ⌨️ 🖨️ 📱 🎧 🎤 🏫 🎓 🎒 🧮 🔍 💡 📊 📈 📉',
  과학: '🔬 🧪 🧫 🧬 ⚗️ 🔭 🧲 ⚛️ 🧠 🫀 🫁 🦴 🦷 👁️ 💉 💊 🩺 🩹 🦠 🌡️ 🌍 🌱 🍃 🔥 💧 ⚡ ☀️ 🌙 🌧️ ❄️ 🪐 🚀',
  생활: '🍚 🍜 🍔 🍕 🍎 🍌 🥛 ☕ 🧋 🍰 🍫 💧 🏃 🚶 🚴 ⚽ 🏀 🏸 🎸 🎵 🎮 🎬 🛏️ 🛁 🧹 🧺 🛒 🚌 🚇 🏠 💰 🎁 🎂 🐶 🐱 🌸',
  기호: '⭐ 🌟 ✨ ❤️ 🧡 💛 💚 💙 💜 🖤 💯 ✅ ☑️ ✔️ ❌ ⭕ ❗ ❓ ‼️ ⚠️ 🚫 🔴 🟠 🟡 🟢 🔵 🟣 ➡️ ⬅️ ⬆️ ⬇️ ↩️ 🔁 ➕ ➖ ✖️ ➗ 🔔 💬 💭 🏆 🥇'
};
export const MAX_FAV = 5;
export const GROUPS = Object.entries(G).map(([k, v]) => [k, v.split(' ')]);
export const DEFAULT_EMOJI = ['⭐', '❗', '❓', '✅', '💡'];
const seg = new Intl.Segmenter('ko', { granularity: 'grapheme' });
export const emojisIn = (s) => [...seg.segment(String(s))].map((x) => x.segment).filter((x) => x.length <= 24 && /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(x));
