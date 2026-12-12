# Try the registry graph in Aura

1. Create a dedicated Neo4j AuraDB instance in [Aura Console](https://console.neo4j.io/). Save the generated password. Allow the instance to finish provisioning.
2. In the Ariadne repository, create a local `.env` with the following values. The URI is the HTTPS Query API host for the instance, using the hostname shown in the Aura connection details.

```dotenv
NEO4J_URI=https://YOUR_INSTANCE_ID.databases.neo4j.io
NEO4J_USERNAME=neo4j
NEO4J_PASSWORD=YOUR_INSTANCE_PASSWORD
NEO4J_DATABASE=neo4j
```

3. With Node 22, Relate on PATH, and the April 2021 snapshot installed, generate the local registry and inspect the transfer plan.

```powershell
npm.cmd run export-demo -- --registry
```

```powershell
npm.cmd run aura:seed -- --dry-run
```

4. Run the seed command when you are ready to write to that Aura instance. Ariadne creates a fresh local graph from registry records and MeSH, and scopes the transfer to concept, trial, criterion, expression and atom labels.

```powershell
npm.cmd run aura:seed
```

5. Pull the breast neoplasms slice and verify the resulting local demo. The
   command queries the same Aura database for public trial and criterion
   evidence before and after the Relate pull. It rejects drift, missing
   evidence or any patient label or relationship in the pulled graph. The
   pull prints the path of its local `snapshot.json`. Synthetic cases are
   attached locally for the demo. [Neo4j Query API](https://neo4j.com/docs/query-api/current/query/)

```powershell
npm.cmd run aura:pull -- --condition "Breast Neoplasms"
```

```powershell
npm.cmd run demo:aura
```

```powershell
npm.cmd run aura:diff -- --baseline "build/aura-pull-FIRST/snapshot.json" --current "build/aura-pull-SECOND/snapshot.json"
```

Open the localhost address printed by the server. To show changes in Evidence,
pull the same condition on two occasions and substitute the paths printed
by the pull commands above. Keep each capture with its companion `demo.json`.
The comparison needs no credentials. It shows additions, changed public
metadata or criterion wording, and IDs absent from the current condition
slice. Absence from the slice alone cannot establish deletion from the registry.
