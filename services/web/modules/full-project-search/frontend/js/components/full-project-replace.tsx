import React, { FC } from 'react'
import { useTranslation } from 'react-i18next'
import { SearchQuery } from '@codemirror/search'
import OLButton from '@/shared/components/ol/ol-button'
import Notification from '@/shared/components/notification'
import {
  OLModal,
  OLModalBody,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import { MatchedFile } from '../util/search-snapshot'
import { ReplaceAllResult } from '../util/replace-all'

export type PendingReplace = {
  query: SearchQuery
  replace: string
  files: MatchedFile[]
  /** The "Files to search" patterns the files were found with */
  fileFilter?: string
  /** Document IDs seen for each path when the counts were confirmed */
  docIds?: Record<string, string>
}

export type ReplaceProgress = { done: number; total: number }

/**
 * The confirmation, progress and outcome of Replace all. Nothing is changed
 * until the user confirms the counts shown here.
 */
export const FullProjectReplace: FC<{
  pending?: PendingReplace
  progress?: ReplaceProgress
  result?: ReplaceAllResult
  tracked: boolean
  onConfirm: () => void
  onCancel: () => void
  onDismissResult: () => void
}> = ({
  pending,
  progress,
  result,
  tracked,
  onConfirm,
  onCancel,
  onDismissResult,
}) => {
  const { t } = useTranslation()

  if (progress) {
    // A modal keeps files from being opened while they are being changed in
    // the background: the editor and Replace all must not hold two copies of
    // the same document at once.
    return (
      <OLModal
        show
        backdrop="static"
        keyboard={false}
        centered
        className="full-project-replace-modal"
        onHide={() => {}}
      >
        <OLModalHeader closeButton={false}>
          <OLModalTitle>{t('search_replace_all')}</OLModalTitle>
        </OLModalHeader>
        <OLModalBody>
          <p className="full-project-replace-status" role="status">
            {t('project_replace_all_progress', {
              done: progress.done,
              total: progress.total,
            })}
          </p>
        </OLModalBody>
      </OLModal>
    )
  }

  if (pending) {
    const matchCount = pending.files.flatMap(file => file.hits).length
    return (
      <div className="full-project-replace-confirm" role="alertdialog">
        <p>
          {t('project_replace_all_confirm', {
            results: t('project_search_result_count', { count: matchCount }),
            files: t('project_search_file_count', {
              count: pending.files.length,
            }),
          })}
        </p>
        <p className="full-project-replace-preview">
          <code>{pending.query.search}</code> →{' '}
          {pending.replace.length > 0 ? (
            <code>{pending.replace}</code>
          ) : (
            <em>{t('project_replace_all_empty')}</em>
          )}
        </p>
        {pending.fileFilter && (
          <p className="full-project-replace-files">
            {t('project_replace_all_only_files', {
              patterns: pending.fileFilter,
            })}
          </p>
        )}
        {tracked && <p>{t('project_replace_all_tracked')}</p>}
        <div className="full-project-replace-actions">
          <OLButton variant="secondary" size="sm" onClick={onCancel}>
            {t('cancel')}
          </OLButton>
          <OLButton variant="danger" size="sm" onClick={onConfirm}>
            {t('search_replace_all')}
          </OLButton>
        </div>
      </div>
    )
  }

  if (result) {
    const failed = result.failedPaths.length > 0
    return (
      <Notification
        type={failed ? 'warning' : 'success'}
        isDismissible
        onDismiss={onDismissResult}
        content={
          <>
            <div>
              {t('project_replace_all_done', {
                results: t('project_search_result_count', {
                  count: result.replacedMatches,
                }),
                files: t('project_search_file_count', {
                  count: result.replacedFiles,
                }),
              })}
            </div>
            {failed && (
              <div>
                {t('project_replace_all_not_changed', {
                  paths: result.failedPaths.join(', '),
                })}
              </div>
            )}
          </>
        }
      />
    )
  }

  return null
}
