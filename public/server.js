// The copy buttons of /server. Without this script they stay hidden and the text can be selected.
if (navigator.clipboard)
  for (const button of document.querySelectorAll('.copy')) {
    const code = button.parentElement.querySelector('code')
    let timer
    button.hidden = false
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(code.textContent)
        button.textContent = 'Tersalin'
      } catch {
        // not allowed: select it, so that only Ctrl+C is left to do
        getSelection().selectAllChildren(code)
        button.textContent = 'Tekan Ctrl+C'
      }
      clearTimeout(timer)
      timer = setTimeout(() => (button.textContent = 'Salin'), 2000)
    })
  }
