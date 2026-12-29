import { defineConfig } from '@prosperokit/cli/config'

export default defineConfig({
  app: {
    name: 'Kura Launcher',
    // Its first name. The hidden content ID is made from it, by which a console that has the app
    // already knows it: keep this, whatever the app is called.
    contentName: 'My Console Ui',
    titleId: 'PPSA91671',
    version: '01.000.000',
    category: 'game',
    language: 'en-US',
    downloadDataSizeMB: 512,
    // The toolkit's own beeps, not those of the console.
    uiSounds: false,
  },
  assets: {
    icon: 'branding/icon.png',
    background: 'branding/background.png',
    launchBackground: 'branding/launch.png',
  },
  ps5: { ftpPort: 2121 },
  dev: { port: 4311 },
  allowInlinedEnv: [],
  nativeModules: ['./native/shelf'],
})
