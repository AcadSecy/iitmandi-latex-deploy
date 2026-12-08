import i18n from 'i18next'
import { RailElement } from '@/features/ide-react/util/rail-types'
import ProjectHealthPanel from './components/project-health-panel'

// A tab in the editor's left rail. The rail reads the title on each render,
// after the translations have loaded.
const projectHealthRailEntry: RailElement = {
  key: 'project-health',
  icon: 'find_in_page',
  get title() {
    return i18n.t('project_health')
  },
  component: <ProjectHealthPanel />,
}

export default projectHealthRailEntry
