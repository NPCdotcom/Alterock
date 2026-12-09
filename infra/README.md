# Infra

Bicep templates will live here.

Provisional defaults (charter §12 D):

- Region: Japan East
- Environments: `dev`, `prod`
- Secrets: Managed Identity first; Key Vault for non-identity secrets
- Parameters isolate subscription / SKU / connector values

No live Azure resources are provisioned by the initial scaffold.
