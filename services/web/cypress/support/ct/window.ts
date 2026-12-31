export function resetMeta() {
  window.metaAttributesCache = new Map()
  window.metaAttributesCache.set('ol-i18n', { currentLangCode: 'en' })
  window.metaAttributesCache.set('ol-ExposedSettings', {
    appName: 'Overleaf',
    validRootDocExtensions: ['tex', 'Rtex', 'ltx', 'Rnw'],
    fileIgnorePattern:
      '**/{{__MACOSX,.git,.texpadtmp,.R,.venv,venv}{,/**},.!(latexmkrc),*.{dvi,aux,log,toc,out,pdfsync,synctex,synctex(busy),fdb_latexmk,fls,nlo,ind,glo,gls,glg,bbl,blg,doc,docx,gz,swp}}',
    hasLinkedProjectFileFeature: true,
    hasLinkedProjectOutputFileFeature: true,
    hasLinkUrlFeature: true,
    enablePandocConversions: true,
  })
  // read when the PDF of the last test is still drawn as the next one begins
  window.metaAttributesCache.set('ol-compileSettings', { compileTimeout: 240 })
}

// Populate meta for top-level access in modules on import
resetMeta()
