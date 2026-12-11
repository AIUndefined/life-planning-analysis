const assert = require('node:assert/strict');
class Node {
  constructor(tag,text=''){this.tag=tag;this.children=[];this.dataset={};this.style={setProperty(name,value){this[name]=value;}};this.textContent=text;}
  get textContent(){return this.children.length?this.children.map(n=>n.textContent).join(''):this.value;}
  set textContent(value){this.value=value;this.children=[];}
  append(...children){this.children.push(...children);}
}
global.document={createElement:tag=>new Node(tag),createTextNode:text=>new Node('#text',text)};
const {render}=require('../static/activity-content.js');
const content='# Advance and improve: （C++11, interview scope）\n## Improve Performance =\nCPU pipeline\n+ cache behavior\n+ branch prediction (enable compilation via conditional data transfers)\n+ register vs memory\n+ compiler optimization\n\n## Memory Bandwidth Optimization\nPrioritize:\n- Block transfers\n- Auto-increment addressing\n- Minimize memory access count';
const root=render(content);
assert.deepEqual(root.children.filter(n=>n.dataset.level).map(n=>[n.tag,n.dataset.level]),[['h3','1'],['h4','2'],['h4','2']]);
assert.deepEqual(root.children.filter(n=>n.tag==='ul').map(n=>n.children.length),[4,3]);
const original=render(content.replace('+ compiler optimization','compiler optimization'));
assert.deepEqual(original.children.filter(n=>n.tag==='ul').map(n=>n.children.length),[3,3]);
const unsafe=render('<img src=x onerror=alert(1)>\u2028plain text');
assert.equal(unsafe.children[0].tag,'p');
assert.equal(unsafe.children[0].children[0].textContent,'<img src=x onerror=alert(1)>\nplain text');

const technical=render('Problem Description\nScenario: A sensor uses SPI commands.\n\nFunctions to Implement\nint spi_command_read(const struct spi_client *client, uint8_t command); // Send a command.\n\nExpected API Usage\nbool device_is_ready(const struct device *dev)\nint spi_transceive(const struct device *dev);\n\nstruct spi_buf {\n    void *buf;\n    size_t len;\n};');
assert.deepEqual(technical.children.filter(n=>n.dataset.level).map(n=>n.dataset.level),['1','2','2']);
assert.equal(technical.children.filter(n=>n.tag==='pre').length,2);
assert.equal(technical.children.find(n=>n.tag==='p').children[0].textContent,'Scenario: A sensor uses SPI commands.');
assert.ok(!technical.children.filter(n=>n.tag==='pre').some(n=>n.children[0].textContent.includes('Expected API Usage')));

const structure='struct spi_bitbang_bus {\n    const struct spi_bitbang_ops *ops;\n    void *context;\n\n    enum spi_mode mode;\n    enum spi_bit_order bit_order;\n    uint8_t cs_active_low;\n};';
const grouped=render('Learning Objectives\n\nFollow the software controller algorithm.\n\n'+structure+'\n\nCPHA = 0 describes the first sampling edge.');
assert.equal(grouped.children.filter(n=>n.tag==='pre').length,1);
assert.equal(grouped.children.find(n=>n.tag==='pre').children[0].textContent,structure);
assert.equal(grouped.children.at(-1).tag,'p');
assert.equal(grouped.children.at(-1).children[0].textContent,'CPHA = 0 describes the first sampling edge.');
const comments='struct example {\n    char *label; // } comment is not the closing brace\n\n    /* } a block comment\n       { is still a comment */\n    const char *message = "}";\n};';
assert.equal(render(comments+'\n\nAfter code.').children[0].children[0].textContent,comments);
const fenced=render('```c\nstruct x {\n\n    int n;\n};\n```\n\nNotes\nProse remains prose.');
assert.equal(fenced.children[0].children[0].textContent,'struct x {\n\n    int n;\n};');
assert.equal(fenced.children.at(-1).tag,'p');

const annotated='struct callbacks {\n    void (*set_sclk)(void *context, uint8_t level);  // 控制時脈電位\n    const char *url = "https://example.com";\n    /* This // belongs to a block comment */\n};';
const annotatedCode=render(annotated).children[0].children[0];
assert.equal(annotatedCode.textContent,annotated);
const codeLines=annotatedCode.children.filter(n=>n.className==='activity-code-line has-comment');
assert.equal(codeLines.length,1);
assert.equal(codeLines[0].children.find(n=>n.className==='activity-code-comment').textContent,'// 控制時脈電位');
assert.equal(codeLines[0].children.find(n=>n.className==='activity-code-statement').textContent,'void (*set_sclk)(void *context, uint8_t level);');
const runtimeDiagram='Task 0: work → watchdog_report(ctx, 0) ──┐\n                                        ├── Heartbeat mask\nTask 1: work → watchdog_report(ctx, 1) ──┘\n                    │\n                    ▼\nSupervisor: watchdog_service(ctx)\n    ├── Missing a heartbeat → Do not feed\n    └── Both present → wdt_feed(dev, channel_id)';
const runtime=render('## Runtime behavior\n'+runtimeDiagram+'\n\n## Concurrency Testing\nReports remain serialized.');
const diagram=runtime.children.find(n=>n.className==='activity-diagram');
assert.equal(diagram.children[0].textContent,runtimeDiagram);
assert.equal(diagram.tabIndex,0);
assert.equal(runtime.children.at(-1).tag,'p');
assert.equal(runtime.children.filter(n=>n.dataset.level).length,2);
const tree='src/\n├── main.c\n└── supervisor.c';
assert.equal(render(tree).children[0].textContent,tree);
const textFence=render('```text\n  supervisor -> feed\n           -> reset\n```\n\nOrdinary prose.');
assert.equal(textFence.children[0].className,'activity-diagram');
assert.equal(textFence.children[0].textContent,'  supervisor -> feed\n           -> reset');
assert.equal(textFence.children.at(-1).tag,'p');
assert.equal(render('The │ symbol separates columns.').children[0].tag,'p');

const systemDiagram='                                            Computer Systems\n                                                       │\n          ┌───────────────┼───────────────┐\n          │                                          │                                           │\n       Build                                   Runtime                              Hardware\n          │                                           │                                          │\n     Compiler                                 Reset                                   MMIO\n     Assembler                               Startup                              Peripherals\n     Linker                                      libc                                        │\n          │                                           │                                          │\n          └───────────────┼───────────────┘\n                                                        │\n                                                     GDB\n                                                        │\n                                               Failure Analysis';
const architecture=render('## Three-Week Learning Outcome\n\n'+systemDiagram).children.at(-1);
assert.equal(architecture.tag,'figure');
assert.equal(architecture.className,'activity-architecture');
assert.equal(architecture.children[0].textContent,'Computer Systems');
assert.deepEqual(architecture.children[1].children.map(branch=>[branch.children[0].textContent,branch.children[1].children.map(item=>item.textContent)]),[
  ['Build',['Compiler','Assembler','Linker']],['Runtime',['Reset','Startup','libc']],['Hardware',['MMIO','Peripherals']]
]);
assert.deepEqual(architecture.children[2].children.map(item=>item.textContent),['GDB','Failure Analysis']);
const architectureSource=architecture.children.at(-1);
assert.equal(architectureSource.tag,'details');
assert.equal(architectureSource.children[0].textContent,'Original diagram');
assert.equal(architectureSource.children[1].textContent,systemDiagram);
assert.equal(architectureSource.children[1].tabIndex,0);
assert.equal(render('```text\n'+systemDiagram+'\n```').children[0].className,'activity-architecture');
assert.equal(render('```c\n'+systemDiagram+'\n```').children[0].tag,'pre');
const fourBranches='                System\n                  │\n┌──────┼──────┼──────┐\nBuild      Runtime     Hardware     Tools\nCompiler   Reset       MMIO         GDB\n└──────┼──────┼──────┘\n                  │\n               Verify';
assert.equal(render(fourBranches).children[0].children[1].children.length,4);
for(const ambiguous of [
  'An additional root\n'+systemDiagram,
  systemDiagram.replace('     Compiler','     Compiler    ambiguous'),
  systemDiagram.replace('          └───────────────┼───────────────┘','          └──────────────────────────────┘'),
  systemDiagram.replace('     Compiler','     ├── Compiler')
])assert.equal(render(ambiguous).children[0].className,'activity-diagram');
const unsafeArchitecture=render(systemDiagram.replace('MMIO','<img src=x>')).children[0];
assert.equal(unsafeArchitecture.children[1].children[2].children[1].children[0].textContent,'<img src=x>');

const health=render('The supervisor validates all orderings of:\nTask 0 report\nTask 1 report\nService call\nInvalid operations\n\n## Error Propagation and Device Readiness\n- -ENODEV: Device not ready\n-ENOMEM, -EBUSY, -ENOTSUP: Resource errors\n-EIO, -EAGAIN: Hardware errors\n-EINVAL: Parameter validation\n\nK_THREAD_STACK_ARRAY_DEFINE(stacks, TASK_COUNT, WORKER_STACK);');
assert.deepEqual(health.children.filter(n=>n.tag==='ul').map(n=>n.children.length),[4,4]);
assert.equal(health.children.filter(n=>n.tag==='ul')[1].children[1].textContent,'-ENOMEM, -EBUSY, -ENOTSUP: Resource errors');
assert.equal(health.children.at(-1).tag,'pre');
const inlineCode=render('Call `watchdog_service(ctx)` with **both reports**.');
assert.deepEqual(inlineCode.children[0].children.filter(n=>n.tag!=='#text').map(n=>n.tag),['code','strong']);
assert.equal(render('`<img src=x onerror=alert(1)>`').children[0].children.find(n=>n.tag==='code').textContent,'<img src=x onerror=alert(1)>');
const profile=render('## Hardware profile\n\n| Property | Selected profile |\n|---|---|\n| Controller | Shield1 I2C, CPU MMIO `0x4002A000` |\n| Target | AT24C02-compatible EEPROM, address `0x50` |\n| Reserved storage | 8 slots × 32 bytes = 256 bytes |\n\nAfter the table.');
const profileTable=profile.children.find(n=>n.className==='activity-table-wrap').children[0];
assert.equal(profileTable.tag,'table');
const [profileHead,profileBody]=profileTable.children;
assert.deepEqual(profileHead.children[0].children.map(n=>n.textContent),['Property','Selected profile']);
assert.ok(profileHead.children[0].children.every(n=>n.scope==='col'));
assert.equal(profileBody.children.length,3);
assert.equal(profileBody.children[0].children[1].children.find(n=>n.tag==='code').textContent,'0x4002A000');
assert.equal(profile.children.at(-1).textContent,'After the table.');
const pipeTable=render('Name | Value\n:--- | ---:\nEscaped | a \\| b\nCode | `x | y`\nHTML | <img src=x onerror=alert(1)>\nMissing |').children[0].children[0];
assert.equal(pipeTable.children[0].children[0].children[1].style.textAlign,'right');
assert.deepEqual(pipeTable.children[1].children.slice(0,3).map(n=>n.children[1].textContent),['a | b','x | y','<img src=x onerror=alert(1)>']);
assert.equal(pipeTable.children[1].children.at(-1).children[1].textContent,'');
assert.equal(render('ordinary | text\nstill prose').children[0].tag,'p');
assert.equal(render('| A | B |\n| --- |\n| 1 | 2 |').children[0].tag,'p');
const tooManyCells=render('| A | B |\n| --- | --- |\n| 1 | 2 | 3 |');
assert.equal(tooManyCells.children.at(-1).textContent,'| 1 | 2 | 3 |');

const recovered=render('## Minimal data structure\n```c\n\nstruct watchdog_ctx {\n    int channel_id;\n};\n\n\n```text\nmask 0x00: neither task reported\nmask 0x03: both reported\n```\n\n```');
const recoveredBlocks=recovered.children.filter(n=>n.tag==='pre');
assert.equal(recoveredBlocks.length,2);
assert.equal(recoveredBlocks[0].textContent,'struct watchdog_ctx {\n    int channel_id;\n};');
assert.equal(recoveredBlocks[1].className,'activity-diagram');
assert.equal(recoveredBlocks[1].textContent,'mask 0x00: neither task reported\nmask 0x03: both reported');
assert.equal(render('```\n\n```').children.length,0);
const nestedFence=render('````text\n```c\nint n;\n```\n````');
assert.equal(nestedFence.children[0].textContent,'```c\nint n;\n```');
assert.equal(render('~~~c\nint n;\n~~~').children[0].textContent,'int n;');

const heartbeatStep='          // 步驟 1：先建立一輪完整的 heartbeat\n\tCHECK(watchdog_init(&ctx, &bus) == 0);\n\tCHECK(watchdog_report(&ctx, 0U) == 0);\n\tCHECK(watchdog_report(&ctx, 1U) == 0); // watchdog_report() 設定對應的 bit';
const pauseStep='\tstruct thread_call feed = {&ctx, 0, -1};\n\n          // 步驟 2：把 feeder 暫停在 mock driver 裡\n          pause_feed = true; // 測試控制旗標\n\tCHECK(pthread_create(&feeder, NULL, service_thread, &feed) == 0);\n\n\t/* Keep the mutex\n\t   until the driver returns. */\n\twhile (!feed_entered)\n\t    CHECK(pthread_cond_wait(&condition, &gate) == 0); // 等待期間已釋放\n\n\tdispose(&ctx);\n\t++cases;';
const heartbeat=render(heartbeatStep+'\n\n接著，啟動 feeder 執行緒。\n\n'+pauseStep+'\n\nwatchdog_service() waits for reports.\n\n## Results\nNo state was lost.');
const heartbeatBlocks=heartbeat.children.filter(n=>n.tag==='pre');
assert.deepEqual(heartbeatBlocks.map(n=>n.textContent),[heartbeatStep,pauseStep]);
assert.deepEqual(heartbeat.children.filter(n=>n.tag==='p').map(n=>n.textContent),['接著，啟動 feeder 執行緒。','watchdog_service() waits for reports.','No state was lost.']);
assert.ok(heartbeatBlocks[0].children[0].children[0].className.includes('is-step'));
assert.equal(heartbeatBlocks[0].children[0].children.filter(n=>n.className?.includes('has-comment')).length,1);
const pauseLines=heartbeatBlocks[1].children[0].children.filter(n=>n.tag==='span');
assert.equal(pauseLines.find(n=>n.textContent.includes('pause_feed = true')).style['--code-indent'],'0ch');
assert.equal(pauseLines.find(n=>n.textContent.includes('pthread_cond_wait')).style['--code-indent'],'4ch');
const preservedIndent=render('```c\n    if (ready) {\n        work();\n    }\n```').children[0];
assert.equal(preservedIndent.textContent,'    if (ready) {\n        work();\n    }');
assert.equal(preservedIndent.children[0].children[2].style['--code-indent'],'4ch');
assert.equal(render('// An ordinary note\n\nNo code follows.').children[0].tag,'p');
assert.deepEqual(render('CHECK(ok());\n\n// A prose note\nExplanation.').children.map(n=>n.tag),['pre','p']);
assert.deepEqual(render('CHECK(ok());\n\n## A heading\n- An item').children.map(n=>n.tag),['pre','h4','ul']);
assert.equal(render('CHECK(ok()); // <img src=x onerror=alert(1)>').children[0].textContent,'CHECK(ok()); // <img src=x onerror=alert(1)>');

const milestone=render('## Practice\nCore verification loop:\nSource Declaration\n       ↓\nObject Section\n       ↓\nLinker Placement\n       ↓\nELF Address\n\n## Deliverable\nDocument:\nBuild Pipeline\n+\nELF Structure\n+\nLinker Model\n\n**Week 1 exit criterion:**\n> Given an ELF file, explain **where objects are stored**.');
const readingFlow=milestone.children.find(n=>n.className==='activity-flow');
assert.equal(readingFlow.tag,'ol');
assert.deepEqual(readingFlow.children.map(n=>n.children.at(-1).textContent),['Source Declaration','Object Section','Linker Placement','ELF Address']);
assert.equal(readingFlow.children.filter(n=>n.children[0].className==='activity-flow-connector').length,3);
assert.deepEqual(milestone.children.find(n=>n.tag==='ul').children.map(n=>n.textContent),['Build Pipeline','ELF Structure','Linker Model']);
assert.equal(milestone.children.at(-1).tag,'blockquote');
assert.equal(milestone.children.at(-1).textContent,'Given an ELF file, explain where objects are stored.');
assert.equal(render('Source\n↓\nBuild\n↓\nELF').children[0].className,'activity-flow');
assert.equal(render('**Core verification loop:**\nSource\n↓\nELF').children[1].className,'activity-flow');
assert.equal(render('```text\nSource\n↓\nELF\n+\nData\n```').children[0].textContent,'Source\n↓\nELF\n+\nData');
assert.equal(render('A standalone arrow ↓ stays in this sentence.').children[0].tag,'p');
assert.equal(render('Source\n↓').children[0].tag,'p');
assert.equal(render('C++\n+ cache behavior').children[0].textContent,'C++');
assert.equal(render('> <img src=x onerror=alert(1)>\n> `safe text`').children[0].textContent,'<img src=x onerror=alert(1)>\nsafe text');
assert.equal(render('> The │ separator remains quoted.\n> A second line.').children[0].tag,'blockquote');

const concurrentReport='          CHECK(watchdog_init(&ctx, &bus) == 0);\n\n\tstruct thread_call a = {&ctx, 0, -1}, b = {&ctx, 1, -1};\n\tpthread_t t0, t1;\n\t\n\tCHECK(pthread_create(&t0, NULL, report_thread, &a) == 0);\n\tCHECK(pthread_create(&t1, NULL, report_thread, &b) == 0);\n\n\tCHECK(pthread_join(t0, NULL) == 0);\n\tCHECK(pthread_join(t1, NULL) == 0);\n\n\tCHECK(a.result == 0 && b.result == 0);\n\tCHECK(ctx.reported_mask == 3U && mock.feed_calls == 0U);';
const concurrentReading=render('兩個 task 共用同一個 context。\n\n'+concurrentReport+'\n\n主執行緒用 join 等兩個 reporter 結束。');
assert.deepEqual(concurrentReading.children.map(n=>n.tag),['p','pre','p']);
assert.equal(concurrentReading.children[1].textContent,concurrentReport);
assert.equal(concurrentReading.children[2].textContent,'主執行緒用 join 等兩個 reporter 結束。');
for(const declaration of ['pthread_t t0, t1;','const pthread_t *threads;','pthread_t* thread;','pthread_t threads[2];','off_t offset = 0; // 位元組偏移','ssize_t result = read(fd, buf, size);','k_tid_t reporter;','message_t value = make_message("a,b;c");']) {
  const declarationReading=render(declaration);
  assert.equal(declarationReading.children[0].tag,'pre',declaration);
  assert.equal(declarationReading.textContent,declaration);
}
for(const prose of ['pthread_t is a thread handle;','off_t describes an offset;','Use pthread_t t0, t1;','pthread_create() starts a reporter thread.'])assert.equal(render(prose).children[0].tag,'p',prose);
const hardwareNotes='## EEPROM verification\n\n#### Hardware Verification\n\nRaspberry Pi Pico | RP2040\nAT24C02 EEPROM module\n\nIt supports firmware flashing without an external debugger.\n\n#### Verification workflow\n\nBuild the firmware.\nFlash the Pico.\nVerify boundary conditions.\nRecord the output.';
const formattedHardware=render(hardwareNotes,{technicalLists:true});
assert.deepEqual(formattedHardware.children.find(n=>n.className==='activity-materials').children.map(n=>n.textContent),['Raspberry Pi Pico | RP2040','AT24C02 EEPROM module']);
assert.deepEqual(formattedHardware.children.find(n=>n.className==='activity-steps').children.map(n=>n.textContent),['Build the firmware.','Flash the Pico.','Verify boundary conditions.','Record the output.']);
assert.ok(formattedHardware.children.some(n=>n.tag==='p'&&n.textContent==='It supports firmware flashing without an external debugger.'));
assert.ok(!render(hardwareNotes).children.some(n=>n.className==='activity-steps'));
assert.equal(render('## Ordinary notes\n\nA line of prose\nA continuation',{technicalLists:true}).children.at(-1).tag,'p');
const equipment=render('## Smart Lighting Controller\nPico W\nAT24C02\n<img src=x onerror=alert(1)>',{technicalLists:true});
assert.equal(equipment.children[1].className,'activity-materials');
assert.equal(equipment.children[1].children[2].textContent,'<img src=x onerror=alert(1)>');
assert.equal(render('#### Verification workflow\n```text\nBuild the firmware.\nFlash the Pico.\n```',{technicalLists:true}).children.at(-1).tag,'pre');
const callbackNote='#### Callback progress\n\nClarify the callback contract.\nTesting: (on native_sim/native/64, 8/8 tests passed)\nZero progress\nPartial progress\n\nPR #124738';
const callback=render(callbackNote,{technicalLists:true});
assert.deepEqual(callback.children.map(n=>n.tag),['h6','p','section','p']);
assert.equal(callback.children[1].textContent,'Clarify the callback contract.');
assert.deepEqual(callback.children[2].children[1].children.map(n=>n.textContent),['Zero progress','Partial progress']);
assert.equal(callback.children[3].textContent,'PR #124738');
assert.equal(render(callbackNote).children[2].textContent,'PR #124738');
const i2cSignatures = [
  'static inline int i2c_write(const struct device *dev, const uint8_t *buf, uint32_t num_bytes, uint16_t addr)',
  'static inline int i2c_write_read(const struct device *dev, uint16_t addr,\n    const void *write_buf, size_t num_write, void *read_buf, size_t num_read)',
  'bool device_is_ready(const struct device *dev)'
].join('\n\n');
const i2cUsage = render('Expected API Usage\n\n' + i2cSignatures + '\n\nCheck device readiness first.', {technicalLists:true});
assert.deepEqual(i2cUsage.children.map(node => node.tag), ['h3', 'pre', 'p']);
assert.equal(i2cUsage.children[1].textContent, i2cSignatures);

const dmaComment='/**\n * Direction the transfers are occurring\n *\n * - 0b000 memory to memory\n * - 0b001 memory to peripheral\n */';
const dmaNotes=render(dmaComment+'\n\n下一段說明。');
assert.deepEqual(dmaNotes.children.map(node=>node.tag),['pre','p']);
assert.equal(dmaNotes.children[0].children[0].textContent,dmaComment);

const referenceSource=dmaComment.replace(' */',' * - others hardware specific\n */');
const bitFields=render(referenceSource,{technicalLists:true}).children[0];
assert.equal(bitFields.tag,'table');
assert.equal(bitFields.children[0].textContent,'Direction the transfers are occurring');
assert.deepEqual(bitFields.children[1].children.map(row=>row.children.map(cell=>cell.textContent)),[
  ['0b000','memory to memory'],['0b001','memory to peripheral'],['others','hardware specific']
]);
assert.equal(render(referenceSource.replace(' * - others',' * Additional note\n * - others'),{technicalLists:true}).children[0].tag,'pre');
assert.equal(render(referenceSource+'\nuint32_t direction;', {technicalLists:true}).children[0].textContent,referenceSource+'\nuint32_t direction;');
const numberedTitle=render('####126731 drivers: i2c: ameba: propagate TX DMA configuration errors',{technicalLists:true}).children[0];
assert.equal(numberedTitle.tag,'h3');
assert.equal(numberedTitle.children[0].textContent,'#126731');
assert.equal(numberedTitle.children[1].textContent,'drivers: i2c: ameba: propagate TX DMA configuration errors');

const sourceUrl='https://docs.zephyrproject.org/latest/build/dts/intro-syntax-structure.html';
const sourceItem=render('- Syntax and Structure: '+sourceUrl+'.').children[0].children[0];
assert.equal(sourceItem.children.find(node=>node.tag==='a').href,sourceUrl);
assert.equal(sourceItem.textContent,'Syntax and Structure: '+sourceUrl+'.');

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
