import MaterialIcon from '@/shared/components/material-icon'

import { Nav, NavLink, TabContainer, TabContent } from 'react-bootstrap'
import { SettingsEntry } from '../context/types'
import SettingsTabPane from './settings-tab-pane'

export const SettingsModalBody = ({
  activeTab,
  setActiveTab,
  settingsTabs,
}: {
  activeTab: string | null | undefined
  setActiveTab: (tab: string | null | undefined) => void
  settingsTabs: SettingsEntry[]
}) => {
  const tabEntries = settingsTabs.filter(entry => 'sections' in entry)
  const linkEntries = settingsTabs.filter(entry => 'href' in entry)

  return (
    <TabContainer
      transition={false}
      onSelect={setActiveTab}
      activeKey={activeTab ?? undefined}
      id="ide-settings-tabs"
    >
      <div className="d-flex flex-row">
        <div className="ide-settings-tab-nav-wrapper">
          <Nav
            activeKey={activeTab ?? undefined}
            className="d-flex flex-column ide-settings-tab-nav"
          >
            {tabEntries.map(entry => (
              <SettingsNavLink entry={entry} key={entry.key} />
            ))}
          </Nav>
          {linkEntries.length > 0 && (
            <div className="ide-settings-external-links">
              {linkEntries.map(entry => (
                <SettingsNavLink entry={entry} key={entry.key} />
              ))}
            </div>
          )}
        </div>
        <TabContent className="ide-settings-tab-content">
          {tabEntries.map(tab => (
            <SettingsTabPane tab={tab} key={tab.key} />
          ))}
        </TabContent>
      </div>
    </TabContainer>
  )
}

const SettingsNavLink = ({ entry }: { entry: SettingsEntry }) => {
  if ('href' in entry) {
    return (
      <a
        href={entry.href}
        target="_blank"
        rel="noopener"
        className="ide-settings-tab-link ide-settings-tab-link-anchor"
      >
        <MaterialIcon
          className="ide-settings-tab-link-icon"
          type={entry.icon}
          unfilled
        />
        <span>{entry.title}</span>
        <div className="flex-grow-1" />
        <MaterialIcon
          type="open_in_new"
          className="ide-settings-tab-link-external"
        />
      </a>
    )
  } else {
    return (
      <>
        <NavLink
          eventKey={entry.key}
          className="ide-settings-tab-link ide-settings-tab-link-button"
          key={entry.key}
          as="button"
        >
          <MaterialIcon
            className="ide-settings-tab-link-icon"
            type={entry.icon}
            unfilled
          />
          <span>{entry.title}</span>
          <div className="flex-grow-1" />
        </NavLink>
      </>
    )
  }
}
