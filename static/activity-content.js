"use strict";
// CSV prose is always rendered as text. Web links are built with DOM nodes.
const ActivityContent = (() => {
  const normalize = value => String(value).replace(/\r\n?|\u2028|\u2029/g,"\n");
  function appendProse(node,text) {
    let start=0;
    for(const match of text.matchAll(/\bhttps?:\/\/[^\s<>"'`，。；！？）]+/gi)) {
      let address=match[0].replace(/[.,;:!?]+$/,"");
      while(address.endsWith(")") && address.split(")").length>address.split("(").length) address=address.slice(0,-1);
      if(!URL.canParse(address))continue;
      node.append(document.createTextNode(text.slice(start,match.index)));
      const link=document.createElement("a");
      link.href=address;
      link.textContent=address;
      link.target="_blank";
      link.rel="noopener noreferrer";
      node.append(link);
      start=match.index+address.length;
    }
    node.append(document.createTextNode(text.slice(start)));
  }
  function inline(node,text) {
    const parts = text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g);
    for(const part of parts) {
      if(/^\*\*[^*]+\*\*$/.test(part)) {
        const strong=document.createElement("strong"); appendProse(strong,part.slice(2,-2)); node.append(strong);
      } else if(/^`[^`]+`$/.test(part)) {
        const code=document.createElement("code"); code.textContent=part.slice(1,-1); node.append(code);
      } else appendProse(node,part);
    }
  }
  function appendRuleText(node,text) {
    // A compound placeholder at the end of a rule is a naming format.
    const format = text.match(/<[\p{L}\p{N}_ -]+>(?:[./]<[\p{L}\p{N}_ -]+>)+[ \t]*$/u);
    if (!format) {
      inline(node,text);
      return;
    }
    inline(node,text.slice(0,format.index));
    const code = document.createElement("code");
    code.className = "activity-name-format";
    for (const part of format[0].split(/(?=<)/)) {
      const component = document.createElement("span");
      component.textContent = part;
      code.append(component);
    }
    node.append(code);
  }

  function flowchartTree(source) {
    const [header,...lines] = source.trim().split("\n");
    if (!/^(?:flowchart|graph)\s+(TD|TB|LR|RL|BT)$/i.test(header.trim()) || lines.length > 80) return null;
    const labels = new Map();
    const children = new Map();
    const parents = new Map();
    const nodePattern = String.raw`(\w+)(?:\["([^"\n]{1,160})"\])?`;
    const node = new RegExp("^" + nodePattern + "$");
    const edge = new RegExp("^" + nodePattern + "\\s*-->\\s*" + nodePattern + "$");
    function add(id, label) {
      if (label !== undefined || !labels.has(id)) labels.set(id, label ?? id);
      if (!children.has(id)) children.set(id, []);
    }
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || /^classDef \w+ [\w:#, -]+$/.test(line) || /^class [\w,]+ \w+$/.test(line)) continue;
      const connection = line.match(edge);
      if (connection) {
        const [,from,fromLabel,to,toLabel] = connection;
        if (parents.has(to)) return null;
        add(from,fromLabel);
        add(to,toLabel);
        parents.set(to,from);
        children.get(from).push(to);
      } else {
        const declaration = line.match(node);
        if (!declaration?.[2]) return null;
        add(declaration[1],declaration[2]);
      }
    }
    const roots = [...labels.keys()].filter(id => !parents.has(id));
    if (roots.length !== 1 || labels.size < 2 || labels.size > 40) return null;
    const queue = [roots[0]];
    for (let i = 0; i < queue.length; i++) queue.push(...children.get(queue[i]));
    if (queue.length !== labels.size) return null;
    return {root: roots[0], labels, children};
  }
  const codeName="[A-Za-z_]\\w*(?:(?:\\.|->)[A-Za-z_]\\w*|\\[[^\\]\\n]+\\])*";
  const callStart=new RegExp(`^${codeName}\\s*\\(`);
  const assignment=new RegExp(`^(?:${codeName}\\s*(?:[+*/%&|^-]?=)(?!=).+|(?:\\+\\+|--)${codeName}|${codeName}(?:\\+\\+|--));$`);
  const declarator="(?:\\*\\s*(?:(?:const|volatile)\\s+)*)*[A-Za-z_]\\w*(?:\\s*\\[[^\\]\\n]*\\])*";
  // A typedef name alone is not enough: require complete C declarators so
  // explanations such as "pthread_t is a thread handle;" remain prose.
  const aliasDeclaration=new RegExp(`^(?:(?:static|extern|const|volatile|register)\\s+)*[A-Za-z_]\\w*_t(?:\\s+|(?=\\*))${declarator}(?:\\s*,\\s*${declarator})*\\s*(?:=\\s*.+)?;$`);
  function codeStart(line) {
    if(/^\s*(?:typedef\b|(?:struct|enum|union)\s+\w+\s*(?:\{|$)|(?:for|if|while|switch)\s*\(|(?:(?:static|extern|inline|const|volatile|__IO)\s+)*(?:u?int\d+_t|void|bool|int|size_t|char|float|double|unsigned\s+int|struct\s+\w+|enum\s+\w+)\s+.+[;(\{])/.test(line))return true;
    // Calls and assignments need a statement terminator (or an open call),
    // so a sentence beginning with watchdog_report() stays ordinary prose.
    const syntax={braces:0,parens:0,comment:false};
    const comment=scanCode(line,syntax),statement=(comment<0?line:line.slice(0,comment)).trim();
    return aliasDeclaration.test(statement)||callStart.test(statement)&&(/;\s*$/.test(statement)||syntax.parens>0)||assignment.test(statement);
  }
  // Braces in comments and strings do not end a C block. Blank lines within
  // an open declaration/body remain part of that same reading block.
  function scanCode(line,state) {
    let quote=null;
    for(let i=0;i<line.length;i++) {
      const ch=line[i],next=line[i+1];
      if(state.comment) {if(ch==="*"&&next==="/"){state.comment=false;i++;}continue;}
      if(quote){if(ch==="\\")i++;else if(ch===quote)quote=null;continue;}
      if(ch==="/"&&next==="/")return i;
      if(ch==="/"&&next==="*"){state.comment=true;i++;continue;}
      if(ch==='"'||ch==="'"){quote=ch;continue;}
      if(ch==="{")state.braces++;else if(ch==="}")state.braces--;
      if(ch==="(")state.parens++;else if(ch===")")state.parens--;
    }
    return -1;
  }
  // A comment or blank line joins a code block only when code follows it.
  // Stop at prose, headings, tables and fences instead of absorbing a section.
  function codeFollows(lines,index) {
    const syntax={braces:0,parens:0,comment:false};
    for(let i=index;i<lines.length;i++) {
      const line=lines[i];
      if(!line.trim())continue;
      if(syntax.comment||/^\s*(?:\/\/|\/\*)/.test(line)){scanCode(line,syntax);continue;}
      return codeStart(line);
    }
    return false;
  }
  function tableCells(line) {
    const cells=[];let cell="",ticks=0,separators=0;
    const text=line.trim();
    for(let i=0;i<text.length;i++){
      const ch=text[i];
      if(ch==="\\"&&text[i+1]==="|"){cell+="|";i++;continue;}
      if(ch==="`"){
        let count=1;while(text[i+count]==="`")count++;
        if(!ticks)ticks=count;else if(ticks===count)ticks=0;
        cell+="`".repeat(count);i+=count-1;continue;
      }
      if(ch==="|"&&!ticks){cells.push(cell.trim());cell="";separators++;}else cell+=ch;
    }
    if(!separators)return null;
    cells.push(cell.trim());
    if(cells[0]===""&&text.startsWith("|"))cells.shift();
    if(cells.at(-1)===""&&text.endsWith("|"))cells.pop();
    return cells.length?cells:null;
  }
  // A standalone documentation comment can describe a bit field as a value list.
  // Require the entire comment to match so mixed prose stays intact as source.
  function bitFieldTable(source) {
    const comment=source.trim().match(/^\/\*\*([\s\S]*?)\*\/$/);
    if(!comment)return null;
    const [title,...entries]=comment[1].split("\n").map(line=>line.trim().replace(/^\*\s?/,"")).filter(Boolean);
    if(!title||/^[-*]/.test(title)||entries.length<2)return null;
    const rows=entries.map(entry=>entry.match(/^-\s+(0b[01]+|others)\s+(.+)$/i));
    if(rows.some(row=>!row)||!rows.some(row=>/^0b/i.test(row[1])))return null;
    const table=document.createElement("table"),caption=document.createElement("caption"),body=document.createElement("tbody");
    table.className="activity-table activity-bit-fields";
    caption.textContent=title;
    for(const [,value,description] of rows){
      const row=document.createElement("tr"),key=document.createElement("th"),detail=document.createElement("td");
      key.scope="row";key.textContent=value;
      detail.textContent=description.replace(/,$/,"");
      row.append(key,detail);body.append(row);
    }
    table.append(caption,body);
    return table;
  }
  function render(value,{technicalLists=false}={}) {
    const root=document.createElement("div"); root.className="activity-prose";
    const lines=normalize(value).split("\n");
    let paragraph=[],list=null,fenced=null,fenceType="",fenceMarker="",sectionLabel="";
    let fenceCaption="";
    const fenceLine=/^\s*(`{3,}|~{3,})([^`]*)$/;
    const diagramFence=/^(?:text|plaintext|ascii|txt)$/i;
    const trimBlankLines=text=>text.replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g,"");
    const sequenceParts=(rows,connector)=>rows.length>=3&&rows.length%2===1
      &&rows.every((row,index)=>index%2?connector.test(row.trim()):row.trim()&&row.trim().length<=120&&!connector.test(row.trim()))
      ?rows.filter((_,index)=>index%2===0).map(row=>row.trim()):null;
    const flush=()=>{
      if(!paragraph.length)return;
      if(technicalLists){
        if (/\bproperties\s*[:：]?$|屬性\s*[:：]?$/i.test(sectionLabel)) {
          const definitions = paragraph.map(line => line.trim().match(/^([\w#][\w,#.+-]*)[:：]\s*(\S.*)$/));
          if (definitions.every(Boolean)) {
            const glossary = document.createElement("dl");
            glossary.className = "activity-properties";
            for (const [,name,description] of definitions) {
              const row = document.createElement("div");
              const term = document.createElement("dt");
              const meaning = document.createElement("dd");
              term.textContent = name;
              inline(meaning,description);
              row.append(term,meaning);
              glossary.append(row);
            }
            root.append(glossary);
            paragraph = [];
            return;
          }
        }
        if (paragraph.length > 1 && /(?:\brules|規則)[:：]\s*$/i.test(paragraph[0])) {
          const intro = document.createElement("p");
          intro.className = "activity-rules-intro";
          inline(intro,paragraph[0]);
          const rules = document.createElement("ul");
          rules.className = "activity-rules";
          const variantLabel = /^([^:：]{1,48}(?::\s+|：\s*))(\S.*)$/;
          let variants;
          for (let i=1; i<paragraph.length; i++) {
            const line = paragraph[i];
            const item = document.createElement("li");
            const variant = variants && line.match(variantLabel);
            if (variant) {
              const label = document.createElement("strong");
              label.textContent = variant[1];
              item.append(label);
              appendRuleText(item,variant[2]);
              variants.append(item);
            } else {
              appendRuleText(item,line);
              rules.append(item);
              variants = null;
              if (/[:：]\s*$/.test(line) && variantLabel.test(paragraph[i+1] || "")) {
                variants = document.createElement("ul");
                item.append(variants);
              }
            }
          }
          root.append(intro,rules);
          paragraph = [];
          return;
        }
        const stages=paragraph.join("\n").trim().split(/\n(?=[ \t]*\|[ \t]+[^\n]+\n[ \t]*(?:v|↓)[ \t]*\n)/);
        if(stages.length>1){
          const flow=document.createElement("ol");
          flow.className="activity-stage-flow";
          for(const stage of stages){
            const item=document.createElement("li");
            const transition=stage.match(/^[ \t]*\|[ \t]+([^\n]+)\n[ \t]*(?:v|↓)[ \t]*\n/);
            if(transition){
              const caption=document.createElement("div");
              caption.className="activity-stage-transition";
              inline(caption,transition[1].trim());
              item.append(caption);
            }
            const [title,...description]=stage.slice(transition?.[0].length||0).trim().split("\n");
            const heading=document.createElement("strong");
            inline(heading,title);
            item.append(heading);
            if(description.length){
              const detail=document.createElement("p");
              inline(detail,description.join("\n"));
              item.append(detail);
            }
            flow.append(item);
          }
          root.append(flow);
          paragraph=[];
          return;
        }
        const reference=paragraph.length===1&&/^PR\s+#\d+$/i.test(paragraph[0].trim());
        if(reference){
          const p=document.createElement("p"),badge=document.createElement("span");
          p.className="activity-reference";badge.textContent=paragraph[0].trim();
          p.append(badge);root.append(p);paragraph=[];return;
        }
        const index=paragraph.findIndex(line=>/^\s*(?:Testing|Test results|測試結果|測試)[:：]/i.test(line));
        if(index>=0&&index<paragraph.length-1){
          if(index){const intro=document.createElement("p");inline(intro,paragraph.slice(0,index).join("\n"));root.append(intro);}
          const section=document.createElement("section"),label=document.createElement("p"),checks=document.createElement("ul");
          section.className="activity-testing";label.className="activity-testing-label";
          inline(label,paragraph[index].trim());
          for(const line of paragraph.slice(index+1)){const li=document.createElement("li");inline(li,line.trim());checks.append(li);}
          section.append(label,checks);root.append(section);paragraph=[];return;
        }
      }
      const hasIntro=/[:：](?:\*\*)?\s*$/.test(paragraph[0])&&paragraph.length>1;
      const rows=hasIntro?paragraph.slice(1):paragraph;
      const flow=sequenceParts(rows,/^[↓⇓▼⬇]$/);
      const composition=hasIntro?sequenceParts(rows,/^\+$/):null;
      // Standalone connectors describe relationships, not extra bullet items.
      if(flow||composition){
        if(hasIntro){const p=document.createElement("p");p.className="activity-sequence-label";inline(p,paragraph[0]);root.append(p);}
        const sequence=document.createElement(flow?"ol":"ul");
        if(flow)sequence.className="activity-flow";
        (flow||composition).forEach((text,index)=>{
          const li=document.createElement("li");
          if(flow&&index){const arrow=document.createElement("span");arrow.className="activity-flow-connector";arrow.ariaHidden="true";arrow.textContent=rows[index*2-1].trim();li.append(arrow);}
          const label=document.createElement("span");label.className="activity-flow-label";inline(label,text);li.append(label);sequence.append(li);
        });
        root.append(sequence);paragraph=[];return;
      }
      // Technical activity notes often paste one action/component per line.
      // Only explicit workflow/equipment sections receive inferred lists.
      const workflow=technicalLists&&/^(?:Verification workflow|驗證流程)[:：]?$/i.test(sectionLabel)
        &&paragraph.length>=2&&paragraph.every(line=>line.trim().length<=240);
      const materials=technicalLists&&/(?:Hardware Verification|Materials|Components|Equipment|Controller|硬體驗證|器材|設備|元件)/i.test(sectionLabel)
        &&paragraph.length>=2&&paragraph.every(line=>line.trim().length<=120&&!/[.!?。！？]$/.test(line.trim()));
      if(workflow||materials){
        const group=document.createElement(workflow?"ol":"ul");group.className=workflow?"activity-steps":"activity-materials";
        for(const text of paragraph){const item=document.createElement("li");inline(item,text.trim());group.append(item);}
        root.append(group);paragraph=[];return;
      }
      // A colon followed by short, separate lines is a prose introduction and list.
      const items=paragraph.slice(1);
      const proseList=hasIntro&&items.length>=2&&items.every(line=>line.trim().length<=120);
      const p=document.createElement("p");inline(p,proseList?paragraph[0]:paragraph.join("\n"));root.append(p);
      if(proseList){const ul=document.createElement("ul");for(const text of items){const li=document.createElement("li");inline(li,text.trim());ul.append(li);}root.append(ul);}
      paragraph=[];
    };
    // Recognize only a simple split-and-rejoin diagram. Other source trees and
    // diagrams keep their original monospace presentation.
    const architectureParts=text=>{
      const rows=text.replace(/\t/g,"    ").split("\n");
      const upper=rows.findIndex(row=>/^┌[─┼]+┐$/.test(row.trim()));
      const lower=rows.findIndex((row,index)=>index>upper&&/^└[─┼]+┘$/.test(row.trim()));
      if(upper<1||lower<=upper+2)return null;
      const branchCount=(rows[upper].match(/┼/g)||[]).length+2;
      if(branchCount<3||branchCount>4||branchCount!==(rows[lower].match(/┼/g)||[]).length+2)return null;
      const cells=row=>Array.from(row.replace(/[│┃┌┐└┘├┤┬┴┼╭╮╰╯─━]/g," ").matchAll(/\S(?:.*?\S)?(?= {2,}|$)/g),match=>({text:match[0],column:match.index}));
      const stem=section=>{
        const labels=[];
        for(const row of section){
          if(/[┌┐└┘├┤┬┴┼─━]/.test(row))return null;
          const parts=cells(row);if(parts.length>1)return null;
          if(parts.length)labels.push(parts[0].text);
        }
        return labels;
      };
      const roots=stem(rows.slice(0,upper)),outcomes=stem(rows.slice(lower+1));
      if(!roots||roots.length!==1||!outcomes)return null;
      const branchRows=rows.slice(upper+1,lower);
      const headingIndex=branchRows.findIndex(row=>cells(row).length);
      if(headingIndex<0)return null;
      const headings=cells(branchRows[headingIndex]);
      if(headings.length!==branchCount)return null;
      const branches=headings.map(heading=>({title:heading.text,items:[]}));
      const tolerance=Math.min(...headings.slice(1).map((heading,index)=>heading.column-headings[index].column))/2;
      for(const row of branchRows.slice(headingIndex+1)){
        if(/[┌┐└┘├┤┬┴┼─━]/.test(row))return null;
        const occupied=new Set();
        for(const cell of cells(row)){
          const distances=headings.map(heading=>Math.abs(cell.column-heading.column));
          const closest=Math.min(...distances),index=distances.indexOf(closest);
          if(closest>=tolerance||occupied.has(index)||cell.text.length>120)return null;
          occupied.add(index);branches[index].items.push(cell.text);
        }
      }
      if(branches.some(branch=>!branch.items.length))return null;
      return {root:roots[0],branches,outcomes};
    };
    const diagramSource = pre => {
      const source=document.createElement("details"),label=document.createElement("summary");
      source.className="architecture-source";
      label.textContent=typeof tr==="function"?tr("Original diagram"):"Original diagram";
      source.append(label,pre);
      return source;
    };
    // Only convert a vertical sequence with two unambiguous outcome columns.
    const splitFlow = text => {
      const rows = text.trim().split("\n").map(row => row.trim());
      const fork = rows.findIndex(row => /^┌─+┴─+┐$/.test(row));
      if (fork % 3 !== 2 || rows[fork-1] !== "│" || rows.length < fork+5) return null;
      const steps = [];
      for (let i=0; i<fork-1; i+=3) {
        if (!rows[i] || /[│▼┌┐]/.test(rows[i]) || rows[i+1] !== "│") return null;
        if (i+2 !== fork && rows[i+2] !== "▼") return null;
        steps.push(rows[i]);
      }
      if (!/^│\s+│$/.test(rows[fork+2]) || !/^▼\s+▼$/.test(rows[fork+3])) return null;
      const columns = [rows[fork+1], ...rows.slice(fork+4)].map(row => row.split(/\s{2,}/));
      if (columns.some(pair => pair.length !== 2 || pair.some(value => /[│▼┌┐]/.test(value)))) return null;
      return {steps, columns};
    };
    const diagramBlock=(text,tree=null,flow=splitFlow(text))=>{
      text=trimBlankLines(text);if(!text.trim())return;
      const pre=document.createElement("pre"),code=document.createElement("code");
      pre.className="activity-diagram";pre.tabIndex=0;code.textContent=text;pre.append(code);
      if (tree) {
        const figure = document.createElement("figure");
        figure.className = "activity-architecture activity-flowchart";
        const title = document.createElement("figcaption");
        title.className = "architecture-root";
        title.textContent = tree.labels.get(tree.root);
        const list = parent => {
          const items = document.createElement("ul");
          for (const id of tree.children.get(parent)) {
            const item = document.createElement("li");
            const label = document.createElement("span");
            label.textContent = tree.labels.get(id);
            item.append(label);
            if (tree.children.get(id).length) item.append(list(id));
            items.append(item);
          }
          return items;
        };
        const branches = list(tree.root);
        branches.className = "activity-flowchart-branches";
        figure.append(title,branches,diagramSource(pre));
        root.append(figure);
        return;
      }
      if (flow) {
        const figure = document.createElement("figure");
        figure.className = "activity-architecture activity-split";
        for (const step of flow.steps) {
          const node = document.createElement("div");
          node.className = "architecture-root";
          node.textContent = step;
          figure.append(node);
        }
        const branches = document.createElement("div");
        branches.className = "architecture-branches";
        flow.columns[0].forEach((name, index) => {
          const card = document.createElement("section");
          const heading = document.createElement("h5");
          heading.textContent = name;
          const result = document.createElement("div");
          result.textContent = flow.columns.slice(1).map(pair => pair[index]).join(" ");
          card.append(heading, result);
          branches.append(card);
        });
        figure.append(branches, diagramSource(pre));
        root.append(figure);
        return;
      }
      const architecture=architectureParts(text);
      if(!architecture){root.append(pre);return;}
      const figure=document.createElement("figure");figure.className="activity-architecture";
      const title=document.createElement("figcaption");title.className="architecture-root";inline(title,architecture.root);
      const branches=document.createElement("div");branches.className="architecture-branches";
      for(const branch of architecture.branches){
        const section=document.createElement("section"),heading=document.createElement("h5"),items=document.createElement("ul");
        inline(heading,branch.title);
        for(const text of branch.items){const item=document.createElement("li");inline(item,text);items.append(item);}
        section.append(heading,items);branches.append(section);
      }
      figure.append(title,branches);
      if(architecture.outcomes.length){
        const outcomes=document.createElement("ol");outcomes.className="architecture-outcomes";
        for(const text of architecture.outcomes){const item=document.createElement("li");inline(item,text);outcomes.append(item);}
        figure.append(outcomes);
      }
      figure.append(diagramSource(pre));root.append(figure);
    };
    const codeBlock=(text,inferred=false,parent=root)=>{
      text=trimBlankLines(text);if(!text.trim())return;
      const pre=document.createElement("pre"),child=document.createElement("code");
      const syntax={braces:0,parens:0,comment:false};
      const indentColumns=line=>line.match(/^[ \t]*/)[0].replace(/\t/g,"    ").length;
      const baseIndent=Math.min(...text.split("\n").filter(line=>line.trim()).map(indentColumns));
      let statementIndent=baseIndent,controlBody=false;
      text.split("\n").forEach((line,index)=>{
        if(index)child.append(document.createTextNode("\n"));
        const span=document.createElement("span");span.className="activity-code-line";
        const leading=line.match(/^[ \t]*/)[0],content=line.slice(leading.length);
        // Pasted, unfenced C fragments often have unrelated tab offsets.
        // Align independent statements; retain indentation inside declarations,
        // calls, bodies and the next statement of an unbraced control flow.
        if(inferred&&!syntax.braces&&!syntax.parens&&!syntax.comment&&!controlBody&&content.trim())statementIndent=indentColumns(line);
        span.style.setProperty("--code-indent",`${Math.min(Math.max(0,indentColumns(line)-(inferred?statementIndent:baseIndent)),24)}ch`);
        // Preserve source whitespace for text export while removing the common
        // left offset visually. Continuation lines retain a hanging indent.
        const indentation=document.createElement("span");indentation.className="activity-code-indent";indentation.textContent=leading;span.append(indentation);
        const commentIndex=scanCode(line,syntax);
        const statementText=(commentIndex<0?content:line.slice(leading.length,commentIndex)).trim();
        if(statementText&&!/^\/\*/.test(statementText))controlBody=/^(?:for|if|while)\s*\(/.test(statementText)&&!syntax.braces&&!syntax.parens&&!/[;{]\s*$/.test(statementText);
        if(commentIndex>=0 && line.slice(0,commentIndex).trim()) {
          const prefix=line.slice(leading.length,commentIndex),gap=prefix.match(/[ \t]*$/)[0];
          const statement=document.createElement("span");statement.className="activity-code-statement";statement.textContent=prefix.slice(0,prefix.length-gap.length);
          const spacing=document.createElement("span");spacing.className="activity-code-gap";spacing.textContent=gap;
          const comment=document.createElement("span");comment.className="activity-code-comment";comment.textContent=line.slice(commentIndex);
          span.className+=" has-comment";span.append(statement,spacing,comment);
        } else {
          if(commentIndex>=0)span.className+=" is-comment";
          if(/^\/\/\s*(?:步驟\s*\d+|step\s+\d+)/i.test(content))span.className+=" is-step";
          span.append(document.createTextNode(content));
        }
        child.append(span);
      });
      pre.append(child);parent.append(pre);
    };
    const emitFence=()=>{
      const text=fenced.join("\n");
      const tree = technicalLists && ["", "mermaid"].includes(fenceType) && flowchartTree(text);
      const flow = !fenceType && splitFlow(text);
      if(flow)diagramBlock(text,null,flow);
      else if(tree)diagramBlock(text,tree);
      else if(fenceCaption && text.trim()){
        const figure=document.createElement("figure"),caption=document.createElement("figcaption");
        figure.className="activity-code-example";
        inline(caption,fenceCaption);
        figure.append(caption);
        codeBlock(text,false,figure);
        root.append(figure);
      }else if(fenceCaption){
        const p=document.createElement("p");inline(p,fenceCaption);root.append(p);
      }else if(diagramFence.test(fenceType))diagramBlock(text);
      else codeBlock(text);
      fenced=null;fenceCaption="";
    };
    for(let i=0;i<lines.length;i++) {
      const line=lines[i];
      let fence=line.match(fenceLine);
      // Only a standalone example label immediately introducing fenced code is a caption.
      if(technicalLists && fenced===null && /^[\p{L}\p{N}][^:：\n]{0,78}[:：]$/u.test(line.trim()) && /\bexamples?\b|範例/i.test(line)){
        let next=i+1;
        while(next<lines.length && !lines[next].trim())next++;
        const opening=lines[next]?.match(fenceLine);
        const type = opening?.[2].trim().toLowerCase();
        const firstLine = lines[next+1]?.trim() || "";
        if(opening && type !== "mermaid" && !diagramFence.test(type) && !/^(?:flowchart|graph)\s/i.test(firstLine)){
          fenceCaption=line.trim();
          fence=opening;
          i=next;
        }
      }
      if(fence){
        flush();list=null;
        const marker=fence[1],type=fence[2].trim().toLowerCase();
        if(fenced===null){fenced=[];fenceType=type;fenceMarker=marker;}
        else if(marker[0]===fenceMarker[0]&&marker.length>=fenceMarker.length){
          // Recover a missing closing fence when the next labeled block starts.
          emitFence();
          if(type){fenced=[];fenceType=type;fenceMarker=marker;}
        }else fenced.push(line);
        continue;
      }
      if(fenced!==null){fenced.push(line);continue;}
      if(!line.trim()){
        // Some archived Twister notes separate the rules lead-in from the list.
        if(technicalLists && paragraph.length===1 &&
          /\brules:\s*$/i.test(paragraph[0]) &&
          /^\s*The format of the (?:\*\*)?Test Scenario identifier\b/i.test(lines[i+1] || ""))continue;
        flush();list=null;continue;
      }
      const headers=tableCells(line),separators=i+1<lines.length?tableCells(lines[i+1]):null;
      if(headers&&separators&&headers.length===separators.length&&separators.every(cell=>/^:?-{3,}:?$/.test(cell))){
        flush();list=null;
        const wrap=document.createElement("div"),table=document.createElement("table"),head=document.createElement("thead"),body=document.createElement("tbody"),row=document.createElement("tr");
        wrap.className="activity-table-wrap";wrap.tabIndex=0;table.className="activity-table";table.style.minWidth=`${headers.length*140}px`;
        const align=separators.map(cell=>cell.startsWith(":")&&cell.endsWith(":")?"center":cell.endsWith(":")?"right":"left");
        headers.forEach((text,index)=>{const th=document.createElement("th");th.scope="col";th.style.textAlign=align[index];inline(th,text);row.append(th);});head.append(row);
        i++;
        while(i+1<lines.length){
          const cells=tableCells(lines[i+1]);if(!cells||cells.length>headers.length)break;
          const tr=document.createElement("tr");
          headers.forEach((_,index)=>{const td=document.createElement("td");td.style.textAlign=align[index];inline(td,cells[index]||"");tr.append(td);});body.append(tr);i++;
        }
        table.append(head,body);wrap.append(table);root.append(wrap);continue;
      }
      // A standalone C documentation block can end a note without a declaration.
      if(/^\s*\/\*/.test(line)&&!codeFollows(lines,i)){
        let end=i;
        while(end<lines.length&&!lines[end].includes("*/")&&!/^\s*(?:`{3,}|~{3,})/.test(lines[end]))end++;
        if(end<lines.length&&lines[end].includes("*/")){
          flush();list=null;
          const source=lines.slice(i,end+1).join("\n");
          const table=technicalLists&&bitFieldTable(source);
          if(table)root.append(table);
          else codeBlock(source,true);
          i=end;continue;
        }
      }
      if(codeStart(line)||(/^\s*(?:\/\/|\/\*)/.test(line)&&codeFollows(lines,i))) {
        flush();list=null;
        const block=[line],syntax={braces:0,parens:0,comment:false};scanCode(line,syntax);
        while(i+1<lines.length) {
          const next=lines[i+1];
          if(syntax.braces<=0&&syntax.parens<=0&&!syntax.comment&&!codeStart(next)&&!/^\s*\{/.test(next)
            &&!((!next.trim()||/^\s*(?:\/\/|\/\*)/.test(next))&&codeFollows(lines,i+1)))break;
          block.push(next);scanCode(next,syntax);i++;
        }
        codeBlock(block.join("\n"),true);continue;
      }
      if(/^\s*(?:={4,}|-{4,}|_{4,})\s*$/.test(line)){flush();list=null;root.append(document.createElement("hr"));continue;}
      const numberedTitle=technicalLists&&line.match(/^\s*#{2,6}(\d+)\s+(.+)$/);
      if(numberedTitle){
        flush();list=null;
        const heading=document.createElement("h3"),number=document.createElement("span");
        heading.className="activity-numbered-title";
        number.className="activity-note-number";
        number.textContent="#"+numberedTitle[1];
        heading.append(number);
        inline(heading,numberedTitle[2]);
        root.append(heading);
        continue;
      }
      const heading=line.match(/^\s*(#{1,6})\s+(.+)$/);
      if(heading){flush();list=null;sectionLabel=heading[2];const h=document.createElement(`h${Math.min(6,heading[1].length+2)}`);h.dataset.level=String(heading[1].length);inline(h,heading[2]);root.append(h);continue;}
      // Plain section labels from technical notes use the same hierarchy as Markdown.
      if(/^(?:Problem Description|Learning Objectives|Functions to Implement|Expected API Usage|Implementation Plan|Scope & Constraints|Deliverables|Prerequisites|Overview|Example|Examples|Notes|優先事項|學習目標|問題描述|實作步驟|預期結果)[:：]?$/i.test(line.trim())) {
        flush();list=null;
        const level=root.children.length===0 ? 1 : 2;
        sectionLabel=line.trim();
        const h=document.createElement(`h${level+2}`);h.dataset.level=String(level);inline(h,line.trim());root.append(h);continue;
      }
      const quote=line.match(/^\s*>\s?(.*)$/);
      if(quote){
        flush();list=null;
        const block=document.createElement("blockquote"),p=document.createElement("p"),quoted=[quote[1]];
        while(i+1<lines.length){const next=lines[i+1].match(/^\s*>\s?(.*)$/);if(!next)break;quoted.push(next[1]);i++;}
        inline(p,quoted.join("\n"));block.append(p);root.append(block);continue;
      }
      // Preserve unfenced box-drawing diagrams and source trees as one aligned block.
      if(!paragraph.length&&!list){
        let end=i;
        while(end<lines.length&&lines[end].trim()&&!/^\s*(?:#{1,6}\s|`{3,}|~{3,}|>)/.test(lines[end]))end++;
        const block=lines.slice(i,end);
        if(block.length>1&&block.some(text=>/[│┃┌┐└┘├┤┬┴┼╭╮╰╯]/.test(text))){diagramBlock(block.join("\n"));i=end-1;continue;}
      }
      const item=line.match(/^\s*(?:[-+*•]\s+|\+-\s+)(.+)$/)||line.match(/^\s*(-E[A-Z0-9_]+(?:,\s*-E[A-Z0-9_]+)*\s*:\s*.+)$/);
      if(item){flush();if(!list){list=document.createElement("ul");root.append(list);}const li=document.createElement("li");inline(li,item[1]);list.append(li);continue;}
      list=null;paragraph.push(line);
    }
    flush();if(fenced!==null)emitFence();return root;
  }
  return {normalize,render};
})();
if(typeof module!=="undefined") module.exports=ActivityContent;
