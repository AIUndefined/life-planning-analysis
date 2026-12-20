// All note bodies and scenarios below are synthetic regression fixtures.
const assert = require('node:assert/strict');
class Node {
  constructor(tag,text=''){this.tag=tag;this.children=[];this.dataset={};this.style={setProperty(name,value){this[name]=value;}};this.textContent=text;}
  get textContent(){return this.children.length?this.children.map(n=>n.textContent).join(''):this.value;}
  set textContent(value){this.value=value;this.children=[];}
  append(...children){this.children.push(...children);}
}
global.document={createElement:tag=>new Node(tag),createTextNode:text=>new Node('#text',text)};
const {render}=require('../static/activity-content.js');
const content='# Example workshop: （fictional exercise）\n## Improve Rendering =\nDrawing pipeline\n+ tile caching\n+ batch selection (group drawing commands by layer)\n+ buffers vs textures\n+ shader reuse\n\n## Transfer Efficiency\nPrioritize:\n- Grouped transfers\n- Sequential indexing\n- Reduce duplicate reads';
const root=render(content);
assert.deepEqual(root.children.filter(n=>n.dataset.level).map(n=>[n.tag,n.dataset.level]),[['h3','1'],['h4','2'],['h4','2']]);
assert.deepEqual(root.children.filter(n=>n.tag==='ul').map(n=>n.children.length),[4,3]);
const original=render(content.replace('+ shader reuse','shader reuse'));
assert.deepEqual(original.children.filter(n=>n.tag==='ul').map(n=>n.children.length),[3,3]);
const unsafe=render('<img src=x onerror=alert(1)>\u2028plain text');
assert.equal(unsafe.children[0].tag,'p');
assert.equal(unsafe.children[0].children[0].textContent,'<img src=x onerror=alert(1)>\nplain text');

const technical=render('Problem Description\nScenario: A sensor uses SPI commands.\n\nFunctions to Implement\nint sample_packet_read(const struct sample_client *client, uint8_t command); // Send a command.\n\nExpected API Usage\nbool device_is_ready(const struct demo_device *dev)\nint sample_transfer(const struct demo_device *dev);\n\nstruct sample_buf {\n    void *buf;\n    size_t len;\n};');
assert.deepEqual(technical.children.filter(n=>n.dataset.level).map(n=>n.dataset.level),['1','2','2']);
assert.equal(technical.children.filter(n=>n.tag==='pre').length,2);
assert.equal(technical.children.find(n=>n.tag==='p').children[0].textContent,'Scenario: A sensor uses SPI commands.');
assert.ok(!technical.children.filter(n=>n.tag==='pre').some(n=>n.children[0].textContent.includes('Expected API Usage')));

const structure='struct demo_serial_bus {\n    const struct demo_serial_ops *ops;\n    void *context;\n\n    enum demo_mode mode;\n    enum demo_bit_order bit_order;\n    uint8_t active_low;\n};';
const grouped=render('Learning Objectives\n\nFollow the software controller algorithm.\n\n'+structure+'\n\nMode A uses the rising edge.');
assert.equal(grouped.children.filter(n=>n.tag==='pre').length,1);
assert.equal(grouped.children.find(n=>n.tag==='pre').children[0].textContent,structure);
assert.equal(grouped.children.at(-1).tag,'p');
assert.equal(grouped.children.at(-1).children[0].textContent,'Mode A uses the rising edge.');
const comments='struct example {\n    char *label; // } comment is not the closing brace\n\n    /* } a block comment\n       { is still a comment */\n    const char *message = "}";\n};';
assert.equal(render(comments+'\n\nAfter code.').children[0].children[0].textContent,comments);
const fenced=render('```c\nstruct x {\n\n    int n;\n};\n```\n\nNotes\nProse remains prose.');
assert.equal(fenced.children[0].children[0].textContent,'struct x {\n\n    int n;\n};');
assert.equal(fenced.children.at(-1).tag,'p');

const annotated='struct callbacks {\n    void (*set_level)(void *context, uint8_t level);  // 設定輸出電位\n    const char *url = "https://example.com";\n    /* This // belongs to a block comment */\n};';
const annotatedCode=render(annotated).children[0].children[0];
assert.equal(annotatedCode.textContent,annotated);
const codeLines=annotatedCode.children.filter(n=>n.className==='activity-code-line has-comment');
assert.equal(codeLines.length,1);
assert.equal(codeLines[0].children.find(n=>n.className==='activity-code-comment').textContent,'// 設定輸出電位');
assert.equal(codeLines[0].children.find(n=>n.className==='activity-code-statement').textContent,'void (*set_level)(void *context, uint8_t level);');
const runtimeDiagram='Task 0: work → demo_notify(ctx, 0) ──┐\n                                        ├── Completion flags\nTask 1: work → demo_notify(ctx, 1) ──┘\n                    │\n                    ▼\nCoordinator: demo_dispatch(ctx)\n    ├── Missing a signal → Wait for signal\n    └── Both received → demo_commit(dev, channel_id)';
const runtime=render('## Delivery behavior\n'+runtimeDiagram+'\n\n## Concurrency Testing\nReports remain serialized.');
const diagram=runtime.children.find(n=>n.className==='activity-diagram');
assert.equal(diagram.children[0].textContent,runtimeDiagram);
assert.equal(diagram.tabIndex,0);
assert.equal(runtime.children.at(-1).tag,'p');
assert.equal(runtime.children.filter(n=>n.dataset.level).length,2);
const tree='src/\n├── main.c\n└── coordinator.c';
assert.equal(render(tree).children[0].textContent,tree);
const textFence=render('```text\n  coordinator -> send\n           -> reset\n```\n\nOrdinary prose.');
assert.equal(textFence.children[0].className,'activity-diagram');
assert.equal(textFence.children[0].textContent,'  coordinator -> send\n           -> reset');
assert.equal(textFence.children.at(-1).tag,'p');
assert.equal(render('The │ symbol separates columns.').children[0].tag,'p');

const systemDiagram='                                            Sample Workshop\n                                                       │\n          ┌───────────────┼───────────────┐\n          │                                          │                                           │\n       Build                                   Delivery                              Equipment\n          │                                           │                                          │\n     Planner                                 Queue                                   Sensor\n     Editor                               Dispatch                              Display\n     Packager                                      Receipt                                        │\n          │                                           │                                          │\n          └───────────────┼───────────────┘\n                                                        │\n                                                     Review\n                                                        │\n                                               Quality Check';
const architecture=render('## Example process outcome\n\n'+systemDiagram).children.at(-1);
assert.equal(architecture.tag,'figure');
assert.equal(architecture.className,'activity-architecture');
assert.equal(architecture.children[0].textContent,'Sample Workshop');
assert.deepEqual(architecture.children[1].children.map(branch=>[branch.children[0].textContent,branch.children[1].children.map(item=>item.textContent)]),[
  ['Build',['Planner','Editor','Packager']],['Delivery',['Queue','Dispatch','Receipt']],['Equipment',['Sensor','Display']]
]);
assert.deepEqual(architecture.children[2].children.map(item=>item.textContent),['Review','Quality Check']);
const architectureSource=architecture.children.at(-1);
assert.equal(architectureSource.tag,'details');
assert.equal(architectureSource.children[0].textContent,'Original diagram');
assert.equal(architectureSource.children[1].textContent,systemDiagram);
assert.equal(architectureSource.children[1].tabIndex,0);
assert.equal(render('```text\n'+systemDiagram+'\n```').children[0].className,'activity-architecture');
assert.equal(render('```c\n'+systemDiagram+'\n```').children[0].tag,'pre');
const fourBranches='                System\n                  │\n┌──────┼──────┼──────┐\nBuild      Delivery     Equipment     Tools\nPlanner   Queue       Sensor         Review\n└──────┼──────┼──────┘\n                  │\n               Verify';
assert.equal(render(fourBranches).children[0].children[1].children.length,4);
for(const ambiguous of [
  'An additional root\n'+systemDiagram,
  systemDiagram.replace('     Planner','     Planner    ambiguous'),
  systemDiagram.replace('          └───────────────┼───────────────┘','          └──────────────────────────────┘'),
  systemDiagram.replace('     Planner','     ├── Planner')
])assert.equal(render(ambiguous).children[0].className,'activity-diagram');
const unsafeArchitecture=render(systemDiagram.replace('Sensor','<img src=x>')).children[0];
assert.equal(unsafeArchitecture.children[1].children[2].children[1].children[0].textContent,'<img src=x>');

const health=render('The coordinator checks all orderings of:\nTask 0 report\nTask 1 report\nService call\nInvalid operations\n\n## Input Errors and Availability\n- -ENODEV: Device not ready\n-ENOMEM, -EBUSY, -ENOTSUP: Resource errors\n-EIO, -EAGAIN: Equipment errors\n-EINVAL: Parameter validation\n\nK_THREAD_STACK_ARRAY_DEFINE(stacks, TASK_COUNT, WORKER_STACK);');
assert.deepEqual(health.children.filter(n=>n.tag==='ul').map(n=>n.children.length),[4,4]);
assert.equal(health.children.filter(n=>n.tag==='ul')[1].children[1].textContent,'-ENOMEM, -EBUSY, -ENOTSUP: Resource errors');
assert.equal(health.children.at(-1).tag,'pre');
const inlineCode=render('Call `demo_dispatch(ctx)` with **both reports**.');
assert.deepEqual(inlineCode.children[0].children.filter(n=>n.tag!=='#text').map(n=>n.tag),['code','strong']);
assert.equal(render('`<img src=x onerror=alert(1)>`').children[0].children.find(n=>n.tag==='code').textContent,'<img src=x onerror=alert(1)>');
const profile=render('## Equipment profile\n\n| Property | Example profile |\n|---|---|\n| Controller | Demo controller, register `0x10001000` |\n| Target | Example memory module, address `0x50` |\n| Reserved storage | 4 slots × 16 bytes = 64 bytes |\n\nAfter the table.');
const profileTable=profile.children.find(n=>n.className==='activity-table-wrap').children[0];
assert.equal(profileTable.tag,'table');
const [profileHead,profileBody]=profileTable.children;
assert.deepEqual(profileHead.children[0].children.map(n=>n.textContent),['Property','Example profile']);
assert.ok(profileHead.children[0].children.every(n=>n.scope==='col'));
assert.equal(profileBody.children.length,3);
assert.equal(profileBody.children[0].children[1].children.find(n=>n.tag==='code').textContent,'0x10001000');
assert.equal(profile.children.at(-1).textContent,'After the table.');
const pipeTable=render('Name | Value\n:--- | ---:\nEscaped | a \\| b\nCode | `x | y`\nHTML | <img src=x onerror=alert(1)>\nMissing |').children[0].children[0];
assert.equal(pipeTable.children[0].children[0].children[1].style.textAlign,'right');
assert.deepEqual(pipeTable.children[1].children.slice(0,3).map(n=>n.children[1].textContent),['a | b','x | y','<img src=x onerror=alert(1)>']);
assert.equal(pipeTable.children[1].children.at(-1).children[1].textContent,'');
assert.equal(render('ordinary | text\nstill prose').children[0].tag,'p');
assert.equal(render('| A | B |\n| --- |\n| 1 | 2 |').children[0].tag,'p');
const tooManyCells=render('| A | B |\n| --- | --- |\n| 1 | 2 | 3 |');
assert.equal(tooManyCells.children.at(-1).textContent,'| 1 | 2 | 3 |');

const recovered=render('## Minimal data structure\n```c\n\nstruct demo_context {\n    int channel_id;\n};\n\n\n```text\nmask 0x00: no signals received\nmask 0x03: two signals received\n```\n\n```');
const recoveredBlocks=recovered.children.filter(n=>n.tag==='pre');
assert.equal(recoveredBlocks.length,2);
assert.equal(recoveredBlocks[0].textContent,'struct demo_context {\n    int channel_id;\n};');
assert.equal(recoveredBlocks[1].className,'activity-diagram');
assert.equal(recoveredBlocks[1].textContent,'mask 0x00: no signals received\nmask 0x03: two signals received');
assert.equal(render('```\n\n```').children.length,0);
const nestedFence=render('````text\n```c\nint n;\n```\n````');
assert.equal(nestedFence.children[0].textContent,'```c\nint n;\n```');
assert.equal(render('~~~c\nint n;\n~~~').children[0].textContent,'int n;');

const heartbeatStep='          // 步驟 1：準備示範工作\n\tCHECK(demo_init(&ctx, &sample_bus) == 0);\n\tCHECK(demo_notify(&ctx, 0U) == 0);\n\tCHECK(demo_notify(&ctx, 1U) == 0); // demo_notify() 記錄範例旗標';
const pauseStep='\tstruct demo_call feed = {&ctx, 0, -1};\n\n          // 步驟 2：暫停範例工作者\n          pause_demo = true; // 範例暫停旗標\n\tCHECK(pthread_create(&worker, NULL, demo_worker, &feed) == 0);\n\n\t/* Hold the sample lock\n\t   until the operation completes. */\n\twhile (!demo_entered)\n\t    CHECK(pthread_cond_wait(&ready_cond, &sample_lock) == 0); // 等待時暫時解鎖\n\n\tdemo_cleanup(&ctx);\n\t++attempts;';
const heartbeat=render(heartbeatStep+'\n\n接著，啟動範例工作者。\n\n'+pauseStep+'\n\ndemo_dispatch() waits for signals.\n\n## Results\nNo state was lost.');
const heartbeatBlocks=heartbeat.children.filter(n=>n.tag==='pre');
assert.deepEqual(heartbeatBlocks.map(n=>n.textContent),[heartbeatStep,pauseStep]);
assert.deepEqual(heartbeat.children.filter(n=>n.tag==='p').map(n=>n.textContent),['接著，啟動範例工作者。','demo_dispatch() waits for signals.','No state was lost.']);
assert.ok(heartbeatBlocks[0].children[0].children[0].className.includes('is-step'));
assert.equal(heartbeatBlocks[0].children[0].children.filter(n=>n.className?.includes('has-comment')).length,1);
const pauseLines=heartbeatBlocks[1].children[0].children.filter(n=>n.tag==='span');
assert.equal(pauseLines.find(n=>n.textContent.includes('pause_demo = true')).style['--code-indent'],'0ch');
assert.equal(pauseLines.find(n=>n.textContent.includes('pthread_cond_wait')).style['--code-indent'],'4ch');
const preservedIndent=render('```c\n    if (ready) {\n        work();\n    }\n```').children[0];
assert.equal(preservedIndent.textContent,'    if (ready) {\n        work();\n    }');
assert.equal(preservedIndent.children[0].children[2].style['--code-indent'],'4ch');
assert.equal(render('// An ordinary note\n\nNo code follows.').children[0].tag,'p');
assert.deepEqual(render('CHECK(ok());\n\n// A prose note\nExplanation.').children.map(n=>n.tag),['pre','p']);
assert.deepEqual(render('CHECK(ok());\n\n## A heading\n- An item').children.map(n=>n.tag),['pre','h4','ul']);
assert.equal(render('CHECK(ok()); // <img src=x onerror=alert(1)>').children[0].textContent,'CHECK(ok()); // <img src=x onerror=alert(1)>');

const milestone=render('## Practice\nCore verification loop:\nInput Document\n       ↓\nDraft Section\n       ↓\nPage Placement\n       ↓\nPage Number\n\n## Deliverable\nDocument:\nDraft Pipeline\n+\nPage Structure\n+\nLayout Model\n\n**Week 1 exit criterion:**\n> Given a draft, explain **where sections are placed**.');
const readingFlow=milestone.children.find(n=>n.className==='activity-flow');
assert.equal(readingFlow.tag,'ol');
assert.deepEqual(readingFlow.children.map(n=>n.children.at(-1).textContent),['Input Document','Draft Section','Page Placement','Page Number']);
assert.equal(readingFlow.children.filter(n=>n.children[0].className==='activity-flow-connector').length,3);
assert.deepEqual(milestone.children.find(n=>n.tag==='ul').children.map(n=>n.textContent),['Draft Pipeline','Page Structure','Layout Model']);
assert.equal(milestone.children.at(-1).tag,'blockquote');
assert.equal(milestone.children.at(-1).textContent,'Given a draft, explain where sections are placed.');
assert.equal(render('Source\n↓\nBuild\n↓\nELF').children[0].className,'activity-flow');
assert.equal(render('**Core verification loop:**\nSource\n↓\nELF').children[1].className,'activity-flow');
assert.equal(render('```text\nSource\n↓\nELF\n+\nData\n```').children[0].textContent,'Source\n↓\nELF\n+\nData');
assert.equal(render('A standalone arrow ↓ stays in this sentence.').children[0].tag,'p');
assert.equal(render('Source\n↓').children[0].tag,'p');
assert.equal(render('C++\n+ tile caching').children[0].textContent,'C++');
assert.equal(render('> <img src=x onerror=alert(1)>\n> `safe text`').children[0].textContent,'<img src=x onerror=alert(1)>\nsafe text');
assert.equal(render('> The │ separator remains quoted.\n> A second line.').children[0].tag,'blockquote');

const concurrentReport='          CHECK(demo_init(&ctx, &sample_bus) == 0);\n\n\tstruct demo_call left = {&ctx, 2, -2}, right = {&ctx, 3, -2};\n\tpthread_t first, second;\n\t\n\tCHECK(pthread_create(&first, NULL, notify_worker, &left) == 0);\n\tCHECK(pthread_create(&second, NULL, notify_worker, &right) == 0);\n\n\tCHECK(pthread_join(first, NULL) == 0);\n\tCHECK(pthread_join(second, NULL) == 0);\n\n\tCHECK(left.status == 0 && right.status == 0);\n\tCHECK(ctx.signal_flags == 12U && demo.send_count == 0U);';
const concurrentReading=render('兩個範例工作者共用狀態。\n\n'+concurrentReport+'\n\n主執行緒等待範例工作者完成。');
assert.deepEqual(concurrentReading.children.map(n=>n.tag),['p','pre','p']);
assert.equal(concurrentReading.children[1].textContent,concurrentReport);
assert.equal(concurrentReading.children[2].textContent,'主執行緒等待範例工作者完成。');
for(const declaration of ['pthread_t first, second;','const pthread_t *threads;','pthread_t* thread;','pthread_t threads[2];','off_t offset = 0; // 位元組偏移','ssize_t result = read(fd, buf, size);','k_tid_t reporter;','message_t value = make_message("a,b;c");']) {
  const declarationReading=render(declaration);
  assert.equal(declarationReading.children[0].tag,'pre',declaration);
  assert.equal(declarationReading.textContent,declaration);
}
for(const prose of ['pthread_t is a thread handle;','off_t describes an offset;','Use pthread_t first, second;','pthread_create() starts a reporter thread.'])assert.equal(render(prose).children[0].tag,'p',prose);
const hardwareNotes='## Sample sensor verification\n\n#### Hardware Verification\n\nExample development kit | Model A\nExample temperature module\n\nThe example kit uses a serial console.\n\n#### Verification workflow\n\nBuild the firmware.\nProgram the example kit.\nVerify boundary conditions.\nRecord the output.';
const formattedEquipment=render(hardwareNotes,{technicalLists:true});
assert.deepEqual(formattedEquipment.children.find(n=>n.className==='activity-materials').children.map(n=>n.textContent),['Example development kit | Model A','Example temperature module']);
assert.deepEqual(formattedEquipment.children.find(n=>n.className==='activity-steps').children.map(n=>n.textContent),['Build the firmware.','Program the example kit.','Verify boundary conditions.','Record the output.']);
assert.ok(formattedEquipment.children.some(n=>n.tag==='p'&&n.textContent==='The example kit uses a serial console.'));
assert.ok(!render(hardwareNotes).children.some(n=>n.className==='activity-steps'));
assert.equal(render('## Ordinary notes\n\nA line of prose\nA continuation',{technicalLists:true}).children.at(-1).tag,'p');
const equipment=render('## Sample Garden Controller\nDemo board\nDemo module\n<img src=x onerror=alert(1)>',{technicalLists:true});
assert.equal(equipment.children[1].className,'activity-materials');
assert.equal(equipment.children[1].children[2].textContent,'<img src=x onerror=alert(1)>');
assert.equal(render('#### Verification workflow\n```text\nBuild the firmware.\nProgram the example kit.\n```',{technicalLists:true}).children.at(-1).tag,'pre');
const callbackNote='#### Callback progress\n\nDocument the example callback.\nTesting: (on sample_target, 3/3 tests passed)\nEmpty result\nShort result\n\nPR #123';
const callback=render(callbackNote,{technicalLists:true});
assert.deepEqual(callback.children.map(n=>n.tag),['h6','p','section','p']);
assert.equal(callback.children[1].textContent,'Document the example callback.');
assert.deepEqual(callback.children[2].children[1].children.map(n=>n.textContent),['Empty result','Short result']);
assert.equal(callback.children[3].textContent,'PR #123');
assert.equal(render(callbackNote).children[2].textContent,'PR #123');
const i2cSignatures = [
  'static inline int sample_write(const struct demo_device *dev, const uint8_t *data, uint32_t count, uint16_t channel)',
  'static inline int sample_write_read(const struct demo_device *dev, uint16_t channel,\n    const void *write_buf, size_t num_write, void *read_buf, size_t num_read)',
  'bool device_is_ready(const struct demo_device *dev)'
].join('\n\n');
const i2cUsage = render('Expected API Usage\n\n' + i2cSignatures + '\n\nCheck device readiness first.', {technicalLists:true});
assert.deepEqual(i2cUsage.children.map(node => node.tag), ['h3', 'pre', 'p']);
assert.equal(i2cUsage.children[1].textContent, i2cSignatures);

const dmaComment='/**\n * Sample message routing modes\n *\n * - 0b000 local to local\n * - 0b001 local to remote\n */';
const dmaNotes=render(dmaComment+'\n\n下一段說明。');
assert.deepEqual(dmaNotes.children.map(node=>node.tag),['pre','p']);
assert.equal(dmaNotes.children[0].children[0].textContent,dmaComment);

const referenceSource=dmaComment.replace(' */',' * - others reserved mode\n */');
const bitFields=render(referenceSource,{technicalLists:true}).children[0];
assert.equal(bitFields.tag,'table');
assert.equal(bitFields.children[0].textContent,'Sample message routing modes');
assert.deepEqual(bitFields.children[1].children.map(row=>row.children.map(cell=>cell.textContent)),[
  ['0b000','local to local'],['0b001','local to remote'],['others','reserved mode']
]);
assert.equal(render(referenceSource.replace(' * - others',' * Additional note\n * - others'),{technicalLists:true}).children[0].tag,'pre');
assert.equal(render(referenceSource+'\nuint32_t direction;', {technicalLists:true}).children[0].textContent,referenceSource+'\nuint32_t direction;');
const numberedTitle=render('####456 sample: transport: handle invalid configuration',{technicalLists:true}).children[0];
assert.equal(numberedTitle.tag,'h3');
assert.equal(numberedTitle.children[0].textContent,'#456');
assert.equal(numberedTitle.children[1].textContent,'sample: transport: handle invalid configuration');

const sourceUrl='https://example.com/docs/sample-format.html';
const sourceItem=render('- Sample format: '+sourceUrl+'.').children[0].children[0];
assert.equal(sourceItem.children.find(node=>node.tag==='a').href,sourceUrl);
assert.equal(sourceItem.textContent,'Sample format: '+sourceUrl+'.');

const properties=render('#### Important properties\ncompatible: Device name.\nreg: Address: length pairs.',{technicalLists:true}).children[1];
assert.equal(properties.tag,'dl');
assert.deepEqual(properties.children.map(row=>row.children.map(node=>node.textContent)),[['compatible','Device name.'],['reg','Address: length pairs.']]);

const detailOptions = {technicalLists:true};
const yaml = 'tests:\n  sample.basic:\n    harness: pytest';
for (const gap of ['\n', '\n\n']) {
  const note = 'A test can use multiple devices.\nExample test configuration:' + gap + '~~~yaml\n' + yaml + '\n~~~\n\nNext paragraph.';
  const example = render(note,detailOptions);
  assert.deepEqual(example.children.map(node=>node.tag),['p','figure','p']);
  assert.equal(example.children[0].textContent,'A test can use multiple devices.');
  assert.deepEqual(example.children[1].children.map(node=>[node.tag,node.textContent]),[
    ['figcaption','Example test configuration:'],['pre',yaml]
  ]);
  assert.equal(example.children[2].textContent,'Next paragraph.');
  assert.equal(render(note).children[1].tag,'pre');
}
assert.equal(render('設定範例：\n~~~yaml\n' + yaml,detailOptions).children[0].tag,'figure');
assert.equal(render('Example configuration:\n~~~\n~~~',detailOptions).children[0].textContent,'Example configuration:');
assert.deepEqual(render('Example configuration:\nOrdinary prose.\n\n~~~\n' + yaml + '\n~~~',detailOptions).children.map(node=>node.tag),['p','pre']);
assert.deepEqual(render('## Example diagram:\n~~~text\nA -> B\n~~~',detailOptions).children.map(node=>node.tag),['h4','pre']);

const ruleLines = [
  'Naming rules:',
  'Use a unique name.',
  'Suite name: <Project path>/<Scenario identifier>',
  'Choose the case format:',
  'Ztest tests:  Use <Scenario identifier>.<Suite name>.<Test name>',
  'Standalone tests and samples: Use the last section.',
  'A final note:'
];
const ruleList = render(ruleLines.join('\n'),detailOptions).children[1];
assert.equal(ruleList.className,'activity-rules');
assert.equal(ruleList.children.length,4);
assert.equal(ruleList.textContent,ruleLines.slice(1).join(''));
assert.equal(ruleList.children[1].children.at(-1).textContent,'<Project path>/<Scenario identifier>');
const variants = ruleList.children[2].children.at(-1);
assert.equal(variants.tag,'ul');
assert.equal(variants.children.length,2);
assert.equal(variants.children[0].children[0].textContent,'Ztest tests:  ');
const nameFormat = variants.children[0].children.at(-1);
assert.equal(nameFormat.tag,'code');
assert.equal(nameFormat.className,'activity-name-format');
assert.equal(nameFormat.textContent,'<Scenario identifier>.<Suite name>.<Test name>');
assert.deepEqual(nameFormat.children.map(node=>node.textContent),['<Scenario identifier>.','<Suite name>.','<Test name>']);
assert.ok(!ruleList.children[3].children.some(node=>node.tag==='ul'));
const inlineRule = render('Naming rules:\nUse `<Suite>.<Case>` in examples.',detailOptions).children[1].children[0];
const ruleCode = inlineRule.children.find(node=>node.tag==='code');
assert.equal(ruleCode.textContent,'<Suite>.<Case>');
assert.notEqual(ruleCode.className,'activity-name-format');
const chineseRules = render('命名規則：\n測試類型：\n一般測試：<套件>.<測試>',detailOptions).children[1];
const chineseVariant = chineseRules.children[0].children.at(-1).children[0];
assert.equal(chineseVariant.children[0].textContent,'一般測試：');
assert.equal(chineseVariant.children.at(-1).textContent,'<套件>.<測試>');
console.log('Activity formatting regression checks passed.');

const separatedRules = render([
  'Test Scenario, Test Suite, and Test Case names must follow these basic rules:',
  '',
  'The format of the **Test Scenario identifier** uses dot-separated sections.',
  'Choose a case format:',
  'Ztest tests: Use <Suite>.<Case>',
  '',
  'Sources:',
  '- https://example.com'
].join('\n'), {technicalLists:true});
assert.deepEqual(separatedRules.children.map(node=>node.tag), ['p','ul','p','ul']);
assert.equal(separatedRules.children[1].children.length, 2);
assert.equal(separatedRules.children[1].children[1].children.at(-1).tag, 'ul');

const simpleFlowchart = [
  'flowchart TD',
  '    A["Example system"]',
  '    A --> B["Equipment"]',
  '    A --> C["Delivery"]',
  '    B --> D["Firmware"]',
  '    classDef focus fill:#E9F5E8,stroke:#558855,color:#244422',
  '    class D focus'
].join('\n');
const treeNote = source => render('~~~mermaid\n' + source + '\n~~~', {technicalLists:true}).children[0];
const flowchart = treeNote(simpleFlowchart);
assert.equal(flowchart.className, 'activity-architecture activity-flowchart');
assert.equal(flowchart.children[0].textContent, 'Example system');
assert.deepEqual(flowchart.children[1].children.map(branch=>branch.children[0].textContent), ['Equipment', 'Delivery']);
assert.equal(flowchart.children[1].children[0].children[1].children[0].textContent, 'Firmware');
assert.equal(flowchart.children[2].children[1].textContent, simpleFlowchart);
assert.equal(treeNote(simpleFlowchart + '\n    C --> D').tag, 'pre');
assert.equal(treeNote(simpleFlowchart + '\n    X --> Y\n    Y --> X').tag, 'pre');
assert.equal(treeNote(simpleFlowchart + '\n    click D "https://example.com"').tag, 'pre');
assert.equal(treeNote(simpleFlowchart.replace('Firmware', '<img src=x onerror=alert(1)>'))
  .children[1].children[0].children[1].children[0].children[0].textContent, '<img src=x onerror=alert(1)>');

assert.equal(treeNote(simpleFlowchart.replace("flowchart TD", "graph LR")).className, flowchart.className);

const splitExample = 'Prepare\n │\n ▼\nSubmit\n │\n┌──┴──┐\n Accepted    Rejected\n │     │\n ▼     ▼\n Save     Retry\n changes  (later)';
const splitView = render('```\n'+splitExample+'\n```').children[0];
assert.equal(splitView.tag,'figure');
assert.deepEqual(splitView.children.slice(0,2).map(n=>n.textContent),['Prepare','Submit']);
assert.deepEqual(splitView.children[2].children.map(n=>n.children[1].textContent),['Save changes','Retry (later)']);
assert.equal(splitView.children[3].children[1].textContent,splitExample);
assert.equal(render(splitExample.replace(' changes  (later)',' unclear')).children[0].tag,'pre');
