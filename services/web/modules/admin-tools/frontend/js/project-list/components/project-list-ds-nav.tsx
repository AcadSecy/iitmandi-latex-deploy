import { useTranslation } from 'react-i18next'
import ProjectListTable from './table/project-list-table'
import SearchForm from './search-form'
import ProjectsDropdown from './dropdown/projects-dropdown'
import SortByDropdown from './dropdown/sort-by-dropdown'
import ProjectTools from './table/project-tools/project-tools'
import ProjectListTitle from './title/project-list-title'
import OLCol from '@/shared/components/ol/ol-col'
import OLRow from '@/shared/components/ol/ol-row'
import { TableContainer } from '@/shared/components/ol/ol-table'
import DashApiError from '@/features/project-list/components/dash-api-error'
import getMeta from '@/utils/meta'
import DefaultNavbar from '@/shared/components/navbar/default-navbar'
import Footer from '@/shared/components/footer/footer'
import SidebarDsNav from './sidebar/sidebar-ds-nav'
import overleafLogoDark from '@/shared/svgs/overleaf-a-ds-solution-mallard-dark.svg'
import { getUserName } from '../util/user'
import { useProjectListContext } from '../context/project-list-context'
import { useUserIdentityContext } from '../../user-list/context/user-identity-context'
import Pagination from '@/shared/components/pagination-cep'
import ProjectListSummary from './project-list-summary'
import AdminMobileNav from '../../shared/admin-mobile-nav'

export function ProjectListDsNav() {

  const navbarProps = getMeta('ol-navbar')
  const footerProps = getMeta('ol-footer')

  const { t } = useTranslation()
  const {
    error,
    searchText,
    setSearchText,
    selectedProjects,
    filter,
    projectsOwnerId,
    currentPage,
    setCurrentPage,
    totalPages,
  } = useProjectListContext()
  const { getUserNameById } = useUserIdentityContext()

  const userName = projectsOwnerId ? getUserNameById(projectsOwnerId) : null
  const tableTopArea = (
    <div className="pt-2 pb-3 d-md-none d-flex gap-3">
      {userName && <div className="projects-owner-name pt-1 fs-5 fw-bold text-truncate" translate="no">{userName}</div>}
      <SearchForm
        inputValue={searchText}
        setInputValue={setSearchText}
        className="overflow-hidden flex-grow-1"
      />
    </div>
  )

  return (
    <div className="project-ds-nav-page website-redesign admin-shell">
      <div className="manage-projects-page">
        <DefaultNavbar
          {...navbarProps}
          overleafLogo={overleafLogoDark}
          showCloseIcon
        />
      </div>
      <AdminMobileNav />
      <div className="project-list-wrapper admin-shell-body">
        <SidebarDsNav />
        <div className="project-ds-nav-content-and-messages admin-shell-content">
          <div className="project-ds-nav-content">
            <div className="project-ds-nav-main admin-shell-main">
              {error ? <DashApiError /> : ''}
              <main aria-labelledby="main-content">
                <div className="project-list-header-row position-relative">
                  <ProjectListTitle
                    filter={filter}
                    className="text-truncate"
                  />
                  {projectsOwnerId && (
                    <a className="admin-owner-back d-md-none" href="/admin/user">
                      {t('back_to_user_list')}
                    </a>
                  )}
                  <div className="project-tools">
                    <div className="d-none d-md-block">
                      {selectedProjects.length !== 0 && <ProjectTools />}
                    </div>
                  </div>
                </div>
                <div className="project-ds-nav-project-list">
                  <OLRow className="d-none d-md-block">
                    <OLCol lg={7}>
                      <SearchForm
                        inputValue={searchText}
                        setInputValue={setSearchText}
                        className="admin-search"
                      />
                    </OLCol>
                  </OLRow>
                  <div className="mt-1 d-md-none">
                    <div
                      role="toolbar"
                      className="projects-toolbar"
                      aria-label={t('projects')}
                    >
                      <ProjectsDropdown />
                      <SortByDropdown />
                    </div>
                  </div>
                  {tableTopArea}
                  {selectedProjects.length !== 0 && <div className="d-md-none"><ProjectTools /></div>}
                  <div className="mt-3">
                    <TableContainer bordered>
                      <ProjectListTable />
                    </TableContainer>
                  </div>
                  <div className="mt-3">
                    <ProjectListSummary />
                  </div>
                  <div className="mt-3">
                    <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} />
                  </div>
                </div>
              </main>
            </div>
            <Footer {...footerProps} />
          </div>
        </div>
      </div>
    </div>
  )
}
