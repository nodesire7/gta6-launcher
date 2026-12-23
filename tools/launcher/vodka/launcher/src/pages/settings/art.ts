// The logo, coarser or finer like the picture each preset gives.
const letter = 'M622 644Q615 621 636 621H690Q708 621 715 640L766 780L825 655Q852 585 916 612Q929 619 922 632Q858 618 835 671Q882 637 907 666Q868 655 814 716Q865 681 893 696Q853 696 798 766Q830 734 875 732L818 841Q807 861 790 861H749Q721 861 708 831Z'

export function drawArt(): void {
  const path = new Path2D(letter)
  for (const canvas of document.querySelectorAll<HTMLCanvasElement>('.look canvas')) {
    const context = canvas.getContext('2d')
    const id = canvas.dataset.art!
    const size = canvas.width
    const grid = id === 'max-fps' ? 11 : id === 'performance' ? 20 : size
    const source = document.createElement('canvas')
    source.width = source.height = grid
    const draw = source.getContext('2d', { willReadFrequently: grid < size })
    if (!context || !draw) continue
    const look = canvas.closest<HTMLElement>('.look')!
    const color = getComputedStyle(look).color
    const alpha = look.getAttribute('aria-checked') === 'true' ? 0.24 : 0.15
    draw.scale(grid / 330, grid / 330)
    draw.translate(-604, -575)
    draw.fillStyle = draw.strokeStyle = color
    draw.fill(path)
    if (id === 'quality') {
      draw.save()
      draw.clip(path)
      draw.globalCompositeOperation = 'destination-out'
      draw.lineWidth = 5
      draw.beginPath()
      for (let x = -40; x < 60; x++) {
        draw.moveTo(560 + x * 15, 900)
        draw.lineTo(640 + x * 15, 560)
      }
      draw.stroke()
      draw.restore()
      draw.lineWidth = 7
      draw.stroke(path)
    }
    context.clearRect(0, 0, size, size)
    context.globalAlpha = alpha
    if (grid === size) {
      context.drawImage(source, 0, 0)
      continue
    }
    const pixels = draw.getImageData(0, 0, grid, grid).data
    const step = size / grid
    context.fillStyle = color
    for (let x = 0; x < grid; x++) {
      for (let y = 0; y < grid; y++) {
        const cover = pixels[(y * grid + x) * 4 + 3] / 255
        if (cover <= 0.12) continue
        context.globalAlpha = alpha * cover
        context.fillRect(x * step + 0.5, y * step + 0.5, step - 1.5, step - 1.5)
      }
    }
  }
}
