import useWaitForI18n from '@/shared/hooks/use-wait-for-i18n'
import { I18nLoadError } from '@/shared/components/i18n-load-error'
import withErrorBoundary from '@/infrastructure/error-boundary'
import { GenericErrorBoundaryFallback } from '@/shared/components/generic-error-boundary-fallback'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { UserSettingsProvider } from '@/shared/context/user-settings-context'
import { UsersPageProvider, useUsersPageContext } from './users-page-context.tsx'
import { UserListProvider } from './user-list/context/user-list-context'
import UserListRoot from './user-list/components/user-list-root'
import { ProjectListProvider } from './project-list/context/project-list-context'
import ProjectListRoot from './project-list/components/project-list-root'

function UsersPageSelector() {
  const { page } = useUsersPageContext()

  if (page.type === 'projects') {
    return (
      <ProjectListProvider projectsOwnerId={page.userId}>
        <ProjectListRoot />
      </ProjectListProvider>
    )
  }
  return <UserListRoot />
}

function ManageUsersRoot() {
  const { isReady, error } = useWaitForI18n()

  if (error) return <I18nLoadError />
  if (!isReady) return null

  return (
    <UsersPageProvider>
      <UserListProvider>
        <SplitTestProvider>
          <UserSettingsProvider>
            <UsersPageSelector />
          </UserSettingsProvider>
        </SplitTestProvider>
      </UserListProvider>
    </UsersPageProvider>
  )
}

export default withErrorBoundary(ManageUsersRoot, () => (
  <GenericErrorBoundaryFallback />
))
