// Optional local evaluation. These fixed prompts and counts require no accounts or database.
const { LocalAssistant } = require('../apps/api/dist/local-assistant')
const model = new LocalAssistant({ OLLAMA_ORIGIN: 'http://127.0.0.1:11434' })
const examples = [
  ['What if one gate closes?', 'gateClosure'],
  ['Plan for full capacity', 'fullHouse'],
  ['Check for a venue clash', 'schedule'],
  ['What if Wi-Fi fails?', 'offline'],
  ['Find potential problems and prepare a staffing plan.', 'staffing'],
]

async function evaluate() {
  let correct = 0
  for (const [question, expected] of examples) {
    const choice = await model.scenario(question, {
      gates: 2,
      waiting: 1,
      confirmed: 20,
      conflict: false,
    })
    if (choice?.scenario === expected) correct++
    else console.error(question, 'Expected', expected, 'received', choice?.scenario ?? 'no response')
  }
  console.log(correct + '/' + examples.length + ' Copilot scenarios matched the expected tool.')
  if (correct !== examples.length) process.exitCode = 1
}
evaluate().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
