import { useCallback, useState } from 'react'

export type SidebarTab = 'toc' | 'excerpts' | 'bookmarks'
export type FooterTab = 'none' | 'toc' | 'excerpts' | 'brightness' | 'theme' | 'progress' | 'font'

export function useReaderChrome() {
  const [visible, setVisible] = useState(false)
  const [footerTab, setFooterTab] = useState<FooterTab>('none')
  const [sidebar, setSidebar] = useState(false)
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('toc')

  const hide = useCallback(() => {
    setVisible(false)
    setFooterTab('none')
  }, [])

  const show = useCallback(() => {
    setVisible(true)
  }, [])

  const toggle = useCallback(() => {
    setVisible((current) => {
      if (current) setFooterTab('none')
      return !current
    })
  }, [])

  const openTab = useCallback((tab: FooterTab) => {
    setVisible(true)
    if (tab === 'toc' || tab === 'excerpts') {
      setSidebarTab(tab)
      setFooterTab(tab)
      setSidebar(true)
      return
    }
    setFooterTab((current) => (current === tab ? 'none' : tab))
  }, [])

  const openSidebar = useCallback((tab?: SidebarTab) => {
    if (tab) setSidebarTab(tab)
    setSidebar(true)
    setVisible(true)
  }, [])

  const closeSidebar = useCallback(() => {
    setSidebar(false)
    setFooterTab((current) => (current === 'toc' || current === 'excerpts' ? 'none' : current))
  }, [])

  return {
    visible,
    footerTab,
    sidebar,
    sidebarTab,
    hide,
    show,
    toggle,
    openTab,
    setFooterTab,
    setSidebarTab,
    openSidebar,
    closeSidebar,
  }
}
