import { tokens } from './v3-tokens'

// Pinned to the Paper file "OpenAlgo Mobile v3" (Foundations). If the design changes, change both.
describe('v3 palette', () => {
  it('matches the Paper values for the two looks', () => {
    expect(tokens.roles.light.canvas).toBe('#f5f5f5')
    expect(tokens.roles.light.surface).toBe('#ffffff')
    expect(tokens.roles.light.accent).toBe('#c003a0')
    expect(tokens.roles.dark.canvas).toBe('#040404')
    expect(tokens.roles.dark.surface).toBe('#0a0a0a')
    expect(tokens.roles.dark.accent).toBe('#f94ad3')
  })

  it('uses v3 blue for buy and orange for sell, and green and red for profit and loss', () => {
    expect(tokens.trade.light.buy).toBe('#1957d2')
    expect(tokens.trade.light.sell).toBe('#c14900')
    expect(tokens.trade.dark.buy).toBe('#5ea1ff')
    expect(tokens.trade.dark.sell).toBe('#fe973b')
    expect(tokens.trade.light.profit).toBe('#007a34')
    expect(tokens.trade.light.loss).toBe('#cd1622')
    expect(tokens.trade.dark.profit).toBe('#3ddf7d')
    expect(tokens.trade.dark.loss).toBe('#ff5e5e')
  })

  it('pins every role of the light look', () => {
    expect(tokens.roles.light).toEqual({
      canvas: '#f5f5f5',
      surface: '#ffffff',
      raised: '#f6f6f6',
      pressed: '#ebebeb',
      overlay: '#ffffff',
      line: '#e3e3e3',
      lineStrong: '#cacaca',
      edge: '#808080',
      grid: '#f0f0f0',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      ink: '#0f0f0f',
      onInk: '#fcfcfc',
      accent: '#c003a0',
      onAccent: '#ffffff',
      accentSoft: '#ffe6f7',
      profit: '#007a34',
      loss: '#cd1622',
      buy: '#1957d2',
      sell: '#c14900',
      warning: '#976200',
      info: '#006c9d',
      onFill: '#ffffff',
      profitSoft: '#dcf7e2',
      lossSoft: '#ffe7e5',
      buySoft: '#e4efff',
      sellSoft: '#ffe9d5',
      warningSoft: '#fbeec9',
    })
  })

  it('pins every role of the dark look', () => {
    expect(tokens.roles.dark).toEqual({
      canvas: '#040404',
      surface: '#0a0a0a',
      raised: '#131313',
      pressed: '#242424',
      overlay: '#171717',
      line: '#1e1e1e',
      lineStrong: '#3d3d3d',
      edge: '#636363',
      grid: '#141414',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      ink: '#f3f3f3',
      onInk: '#0a0a0a',
      accent: '#f94ad3',
      onAccent: '#0a0a0a',
      accentSoft: '#401035',
      profit: '#3ddf7d',
      loss: '#ff5e5e',
      buy: '#5ea1ff',
      sell: '#fe973b',
      warning: '#f9c635',
      info: '#6ec3eb',
      onFill: '#0a0a0a',
      profitSoft: '#0a371b',
      lossSoft: '#491414',
      buySoft: '#0e2648',
      sellSoft: '#412308',
      warningSoft: '#3a2c01',
    })
  })

  it('keeps the names the screens already use', () => {
    expect(tokens.light.background).toBe(tokens.roles.light.surface)
    expect(tokens.dark.foreground).toBe(tokens.roles.dark.text)
    expect(tokens.light.destructive).toBe(tokens.roles.light.loss)
    expect(tokens.status.dark.warning).toBe(tokens.roles.dark.warning)
  })
})
