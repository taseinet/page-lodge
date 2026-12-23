// 中文原文也是缺少译文时的回退。只对界面文案和新建的示例取译文，用户输入只作为参数。
(() => {
  'use strict';
  const languageNames={'zh-CN':'简体中文',ja:'日本語',en:'English'};
  const messages=new Map();
  const register=entries=>Object.entries(entries).forEach(([key,pair])=>messages.set(key,pair));
  const read=(key,allowed,initial)=>{
    try{
      const value=localStorage.getItem(key);
      if(allowed.includes(value))return value;
    }catch{}
    return initial;
  };
  const languages=Object.keys(languageNames),themes=['light','dark','system'];
  let locale=read('pagelodge.language',languages,'zh-CN');
  let theme=read('pagelodge.theme',themes,'light');
  const media=matchMedia('(prefers-color-scheme: dark)');
  const root=document.documentElement;
  function apply(){
    root.lang=locale;
    root.dataset.theme=theme==='system'?(media.matches?'dark':'light'):theme;
  }
  function setPreference(name,value){
    if(name==='language'&&languages.includes(value))locale=value;
    else if(name==='theme'&&themes.includes(value))theme=value;
    else return false;
    apply();
    try{localStorage.setItem('pagelodge.'+name,value);return true}catch{return false}
  }
  media.addEventListener('change',()=>{if(theme==='system')apply()});
  apply();
  function translate(lang,key,...values){
    const message=messages.get(key)?.[languages.indexOf(lang)-1]??key;
    return message.replace(/\{(\d+)\}/g,(_,index)=>values[index]??'');
  }
  window.PageLodgeI18n={
    get locale(){return locale},get theme(){return theme},languageNames,register,setPreference,
    t:(key,...values)=>translate(locale,key,...values),translate
  };
  // 每组译文依次为日文和英文。
  register({
    "工作台": ["ワークスペース","Workspace"],
    "书签": ["ブックマーク","Bookmarks"],
    "待办": ["タスク","Tasks"],
    "便签": ["メモ","Notes"],
    "设计规范": ["デザインガイド","Design guide"],
    "分类": ["カテゴリ","Category"],
    "分类名称": ["カテゴリ名","Category name"],
    "书签名称": ["ブックマーク名","Bookmark name"],
    "保存": ["保存","Save"],
    "取消": ["キャンセル","Cancel"],
    "关闭": ["閉じる","Close"],
    "撤销": ["元に戻す","Undo"],
    "已撤销": ["元に戻しました","Undone"],
    "删除": ["削除","Delete"],
    "设置": ["設定","Settings"],
    "外观": ["外観","Appearance"],
    "浅色": ["ライト","Light"],
    "深色": ["ダーク","Dark"],
    "跟随系统": ["システムに合わせる","System"],
    "界面语言": ["表示言語","Language"],
    "浏览工作台": ["ワークスペース内の移動","Workspace navigation"],
    "返回工作台": ["ワークスペースに戻る","Back to workspace"],
    "返回书签": ["ブックマークに戻る","Back to bookmarks"],
    "时间和搜索": ["時刻と検索","Time and search"],
    "搜索工作台": ["ワークスペースを検索","Search workspace"],
    "搜索书签、待办和便签": ["ブックマーク・タスク・メモを検索","Search bookmarks, tasks and notes"],
    "搜索书签、网址和分类": ["名前・URL・カテゴリを検索","Search by name, URL or category"],
    "搜索待办": ["タスクを検索","Search tasks"],
    "搜索便签": ["メモを検索","Search notes"],
    "筛选书签": ["ブックマークを絞り込む","Filter bookmarks"],
    "仅本次页面有效，刷新会丢失修改": ["再読み込みすると変更が失われます","Changes will be lost on reload"],
    "浏览器未能保存数据，刷新将丢失本次修改": ["保存できませんでした。再読み込みすると変更が失われます","Could not save. Reloading will discard changes."],
    "仅本次页面有效，无法保存偏好": ["設定を保存できません。このページでのみ有効です","Preferences apply to this page only. Saving failed."],
    "常用书签": ["よく使うサイト","Favorites"],
    "办公协作": ["仕事・共同作業","Collaboration"],
    "设计灵感": ["デザインの参考","Design inspiration"],
    "开发工具": ["開発ツール","Developer tools"],
    "生活娱乐": ["暮らし・趣味","Leisure"],
    "待整理": ["未整理","Unsorted"],
    "Google 云端硬盘": ["Google ドライブ","Google Drive"],
    "Google 翻译": ["Google 翻訳","Google Translate"],
    "Google 日历": ["Google カレンダー","Google Calendar"],
    "Google 文档": ["Google ドキュメント","Google Docs"],
    "MDN 参考文档": ["MDN リファレンス","MDN Web Docs"],
    "哔哩哔哩": ["bilibili","Bilibili"],
    "整理本周项目进度": ["今週の進捗をまとめる","Review this week’s progress"],
    "确认首页设计稿": ["トップページのデザインを確認","Review the homepage design"],
    "预约周五的会议室": ["金曜の会議室を予約","Book a room for Friday"],
    "回复合作邮件": ["取引先に返信","Reply to partners"],
    "周会备忘": ["定例会メモ","Weekly meeting"],
    "周三 10:00，二楼小会议室。\n记得带上新版原型和反馈清单。": ["水曜 10:00、2階の小会議室。\n新しい試作版と意見リストを持参。","Wednesday at 10 in the small meeting room.\nBring the new prototype and feedback."],
    "周末散步路线": ["週末の散歩コース","Weekend walk"],
    "平江路 → 相门城墙 → 耦园\n傍晚去河边喝一杯茶。": ["平江路 → 相門の城壁 → 耦園\n夕方に川辺でお茶を飲む。","Pingjiang Road → Xiangmen Gate → Couple’s Garden\nHave tea by the river at dusk."],
    "右键或按 Shift + F10 管理书签": ["右クリックまたは Shift + F10 でブックマークを管理","Right-click or press Shift + F10 to manage this bookmark"],
    "添加书签": ["ブックマークを追加","Add bookmark"],
    "拖动标题调整分类顺序": ["ドラッグしてカテゴリを並べ替え","Drag to reorder categories"],
    "添加到此分类": ["このカテゴリに追加","Add to this category"],
    "管理分类": ["カテゴリを管理","Manage category"],
    "添加第一条书签": ["最初のブックマークを追加","Add your first bookmark"],
    "我的书签": ["マイブックマーク","My bookmarks"],
    "全部": ["すべて","All"],
    "推荐": ["おすすめ","Recommended"],
    "新建分类": ["新しいカテゴリ","New category"],
    "没有匹配的书签": ["該当するブックマークはありません","No matching bookmarks"],
    "待办清单": ["タスク一覧","Tasks"],
    "今日待办": ["今日のタスク","Today’s tasks"],
    "添加待办": ["タスクを追加","Add task"],
    "未完成": ["未完了","Open"],
    "已完成": ["完了","Completed"],
    "取消完成": ["未完了に戻す","Mark as open"],
    "完成待办": ["完了にする","Mark as done"],
    "打开关联网页": ["リンクを開く","Open link"],
    "重要": ["重要","Important"],
    "暂无匹配的待办": ["該当するタスクはありません","No matching tasks"],
    "全部待办": ["すべてのタスク","All tasks"],
    "随手便签": ["クイックメモ","Quick notes"],
    "添加便签": ["メモを追加","Add note"],
    "暂无匹配的便签": ["該当するメモはありません","No matching notes"],
    "全部便签": ["すべてのメモ","All notes"],
    "模拟暂停": ["一時停止中（デモ）","Paused demo"],
    "模拟同步": ["同期デモ","Sync demo"],
    "本地模式": ["ローカル","Local mode"],
    "所有分类都已有这个网址": ["すべてのカテゴリにこのURLがあります","This URL is in every category"],
    "添加副本": ["別のカテゴリにも追加","Add a copy"],
    "各分类共用名称、网址和图标，排列顺序各自独立。仅列出还没有这个网址的分类。": ["名前・URL・アイコンは共通で、並び順はカテゴリごとに管理します。このURLがないカテゴリのみ表示しています。","Copies share the name, URL and icon. Each category has its own order. Only categories without this URL are shown."],
    "目标分类": ["追加先のカテゴリ","Destination category"],
    "请选择尚无这个网址的其他分类。": ["このURLがない別のカテゴリを選んでください。","Choose a category without this URL."],
    "已添加副本到「{0}」": ["「{0}」にも追加しました","Added a copy to “{0}”"],
    "编辑书签": ["ブックマークを編集","Edit bookmark"],
    "{0}共用名称和网址。": ["{0}で名前とURLを共有しています。","The name and URL are shared across {0}. "],
    "这条书签也在已勾选的分类中，从任一入口改名或改网址都会参与同步。": ["同期対象のカテゴリにもあるため、どこで変更しても名前とURLが同期されます。","This bookmark also belongs to a synced category. Changes from any copy will sync. "],
    "更换分类只移动当前入口。": ["カテゴリの変更はこの項目だけに適用されます。","Changing the category moves only this copy."],
    "网址": ["URL","URL"],
    "名称": ["名前","Name"],
    "例如 example.com": ["例 example.com","e.g. example.com"],
    "留空时使用网站域名": ["空欄の場合はドメイン名を使用","Leave blank to use the domain"],
    "所属分类": ["カテゴリ","Category"],
    "请填写有效的网页地址，支持 HTTP 和 HTTPS。": ["有効なHTTPまたはHTTPSのURLを入力してください。","Enter a valid HTTP or HTTPS URL."],
    "如需在其他分类中使用，请从「{0}」添加副本。": ["他のカテゴリには「{0}」から追加してください。","To use it elsewhere, add a copy of “{0}”."],
    "请检查输入的网址。": ["URLを確認してください。","Check the URL."],
    "该网址已存在于{0}。": ["このURLはすでに{0}にあります。","This URL is already in {0}. "],
    "这个分类已包含该书签，请选择其他分类。": ["このカテゴリにはすでに登録されています。別のカテゴリを選んでください。","This category already has the bookmark. Choose another."],
    "书签已更新": ["ブックマークを更新しました","Bookmark updated"],
    "已添加副本，沿用原书签名称": ["元の名前で追加しました","Copy added with the original name"],
    "书签已添加": ["ブックマークを追加しました","Bookmark added"],
    "重命名分类": ["カテゴリ名を変更","Rename category"],
    "例如 资料查阅": ["例 参考資料","e.g. Reference"],
    "请填写分类名称。": ["カテゴリ名を入力してください。","Enter a category name."],
    "已有同名分类，请换一个名称。": ["同じ名前のカテゴリがあります。別の名前を入力してください。","That category already exists. Choose another name."],
    "分类名称已更新": ["カテゴリ名を変更しました","Category renamed"],
    "已新建分类": ["カテゴリを作成しました","Category created"],
    "请先新建一个分类，再移除最后一个分类": ["最後のカテゴリを削除する前に、新しいカテゴリを作成してください","Create another category before removing the last one"],
    "删除分类": ["カテゴリを削除","Delete category"],
    "确定删除「{0}」吗？": ["「{0}」を削除しますか？","Delete “{0}”?"],
    "将其中的 {0} 条书签移到": ["ブックマーク{0}件の移動先","Move bookmarks ({0}) to"],
    "请选择其他分类来接收书签。": ["移動先のカテゴリを選んでください。","Choose a destination category."],
    "分类已删除": ["カテゴリを削除しました","Category deleted"],
    "确认删除分类": ["削除する","Delete category"],
    "{0} 条重复书签将自动合并，保留目标分类中的原位置。": ["重複する{0}件は移動先の位置を保ってまとめます。","Duplicates merged in place: {0}. "],
    "{0} 条书签将按原顺序追加到末尾。": ["残りの{0}件は元の順序で末尾に追加します。","Appended in the original order: {0}."],
    "编辑待办": ["タスクを編集","Edit task"],
    "待办事项": ["タスク名","Task"],
    "需要完成什么？": ["何をしますか？","What needs doing?"],
    "关联网址（可选）": ["関連URL（任意）","Link (optional)"],
    "标为重要": ["重要にする","Mark as important"],
    "请填写待办事项。": ["タスクを入力してください。","Enter a task."],
    "请检查关联网址，支持 HTTP 和 HTTPS。": ["リンクを確認してください。HTTPとHTTPSのみ使用できます。","Check the link. Use HTTP or HTTPS."],
    "待办已更新": ["タスクを更新しました","Task updated"],
    "已添加到待办清单": ["タスクを追加しました","Task added"],
    "杏黄": ["アプリコット","Apricot"],
    "水青": ["水浅葱","Mint"],
    "雾蓝": ["霞色","Mist blue"],
    "藕粉": ["薄紅","Blush"],
    "编辑便签": ["メモを編集","Edit note"],
    "标题": ["タイトル","Title"],
    "一句话概括": ["短いタイトル","A short title"],
    "内容": ["内容","Text"],
    "写下你的想法": ["アイデアを書き留める","Write your thoughts"],
    "置顶": ["固定","Pin"],
    "转为待办": ["タスクにする","Create task"],
    "请填写标题或内容。": ["タイトルか本文を入力してください。","Enter a title or some text."],
    "便签已更新": ["メモを更新しました","Note updated"],
    "便签已添加": ["メモを追加しました","Note added"],
    "已导入 {0} 条书签": ["ブックマークを{0}件取り込みました","Bookmarks imported: {0}"],
    "显示江南水乡插画": ["江南の水郷の風景を表示","Show the waterside landscape"],
    "紧凑书签": ["ブックマークをコンパクトに表示","Compact bookmarks"],
    "同步": ["同期","Sync"],
    "导入 Chrome 书签": ["Chrome ブックマークを取り込む","Import Chrome bookmarks"],
    "同步演示": ["同期デモ","Sync demo"],
    "恢复示例数据": ["サンプルを復元","Reset sample data"],
    "这是本地原型，书签、待办和便签仅保存在此浏览器。请使用测试数据。": ["この試作版はこのブラウザにのみ保存します。テスト用のデータをお使いください。","This prototype stores bookmarks, tasks and notes in this browser only. Use test data."],
    "这是本地原型，书签仅保存在此浏览器。请使用测试数据。": ["この試作版のブックマークはこのブラウザにのみ保存されます。テスト用のデータをお使いください。","This prototype saves bookmarks in this browser only. Use test data."],
    "暂无书签": ["ブックマークはありません","No bookmarks"],
    "、": ["、",", "],
    "{0} 条": ["{0}件","{0}"],
    "同时删除这条书签？": ["すべてのカテゴリから削除しますか？","Delete this bookmark everywhere?"],
    "除了「{0}」，以下分类也在使用「{1}」。": ["「{1}」は「{0}」のほか、次のカテゴリでも使われています。","“{1}” is in “{0}” and the following categories."],
    "确认后，这条书签会从 {0} 个分类中一起删除。7 秒内可撤销。": ["{0}個のカテゴリから削除します。7秒以内なら元に戻せます。","This removes it from all {0} categories. You have 7 seconds to undo."],
    "同时删除": ["すべて削除","Delete everywhere"],
    "全都不删除": ["削除しない","Keep all"],
    "已删除「{0}」": ["「{0}」を削除しました","Deleted “{0}”"],
    "原分类已删除，无法恢复到原位置": ["元のカテゴリが削除されたため、復元できません","The original category no longer exists"],
    "已撤销删除": ["削除を取り消しました","Deletion undone"],
    "将清除这份原型中导入和编辑的书签、分类、待办、便签及显示设置。浏览器原有书签不受影响。": ["この試作版のブックマーク、カテゴリ、タスク、メモと表示設定をリセットします。ブラウザのブックマークには影響しません。","Reset this prototype’s bookmarks, categories, tasks, notes and display settings. Your browser bookmarks will stay intact."],
    "将重置本原型的书签、分类和显示设置。浏览器原有书签不受影响。": ["この試作版のブックマーク、カテゴリ、表示設定をリセットします。ブラウザのブックマークには影響しません。","Reset the prototype’s bookmarks, categories and display settings. Your browser bookmarks will stay intact."],
    "已恢复示例数据": ["サンプルを復元しました","Sample data restored"],
    "确认恢复": ["復元する","Reset"],
    "清空搜索后即可折叠分类": ["検索をクリアするとカテゴリを折りたためます","Clear the search to collapse categories"],
    "上移分类": ["上に移動","Move category up"],
    "下移分类": ["下に移動","Move category down"],
    "添加到待办": ["タスクに追加","Add to tasks"],
    "删除书签": ["ブックマークを削除","Delete bookmark"],
    "待办已删除": ["タスクを削除しました","Task deleted"],
    "便签已删除": ["メモを削除しました","Note deleted"],
    "目标分类已有这个网址，书签保留在原位": ["移動先に同じURLがあるため、移動しませんでした","This URL is already there. The bookmark has not moved."],
    "已调整顺序": ["並び順を変更しました","Order updated"]
  });
})();
