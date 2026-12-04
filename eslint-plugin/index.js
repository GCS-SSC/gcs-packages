import noDirectAuthorize from './no-direct-authorize.js'
import noServerSecrets from './no-server-secrets.js'

export { createAuthorizationGuard } from './require-authorization-guard.js'

export default {
  meta: { name: '@gcs-ssc-portal-portail/eslint-plugin' },
  rules: {
    'no-direct-authorize': noDirectAuthorize,
    'no-server-secrets': noServerSecrets
  }
}
