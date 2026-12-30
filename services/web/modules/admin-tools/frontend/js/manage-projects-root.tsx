import useWaitForI18n from '@/shared/hooks/use-wait-for-i18n'
import { I18nLoadError } from '@/shared/components/i18n-load-error'
import withErrorBoundary from '@/infrastructure/error-boundary'
import { GenericErrorBoundaryFallback } from '@/shared/components/generic-error-boundary-fallback'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { UserSettingsProvider } from '@/shared/context/user-settings-context'
import { UserListProvider } from './user-list/context/user-list-context'
import { ProjectListProvider } from './project-list/context/project-list-context'
import ProjectListRoot from './project-list/components/project-list-root'

function ManageProjectsRoot() {
  const { isReady, error } = useWaitForI18n()

  if (error) return <I18nLoadError />
  if (!isReady) return null

  return (
    <UserListProvider>
      <ProjectListProvider projectsOwnerId={null}>
        <SplitTestProvider>
          <UserSettingsProvider>
            <ProjectListRoot />
          </UserSettingsProvider>
        </SplitTestProvider>
      </ProjectListProvider>
    </UserListProvider>
  )
}

export default withErrorBoundary(ManageProjectsRoot, () => (
  <GenericErrorBoundaryFallback />
))

