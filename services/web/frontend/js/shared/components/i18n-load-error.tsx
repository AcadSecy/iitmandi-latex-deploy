import { location } from '@/shared/components/location'

export function I18nLoadError() {
  return (
    <div className="error-boundary-container">
      <p role="alert">Could not load the page. Please try again.</p>
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => location.reload()}
      >
        Reload
      </button>
    </div>
  )
}
