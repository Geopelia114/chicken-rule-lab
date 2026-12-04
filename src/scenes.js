'use strict';
const $ = id => document.getElementById(id);
const limit = (value, low, high) => Math.min(high, Math.max(low, value));
const numberText = new Intl.NumberFormat('zh-CN');
const format = n => numberText.format(n);
const halfFov = Math.tan(54 * Math.PI / 360);
const CHUNK = 32, SHIFT = 5, MASK = CHUNK - 1;
const dx = [0,1,0,-1], dz = [-1,0,1,0];
const chapterNames=['平面转向','两张规则表与计数','空中的蜜蜂','起始地面','两只鸡','结局图谱'];
const palette=[0,1,2,4,5,6,7,8,9,10,11,12];
const materialNames=['草地','橙','蓝','白','红','青','紫','黄','品红','黑','棕','浅蓝','粉'];
const turnNames={R:'右转',L:'左转',S:'直行',B:'掉头',U:'上转',D:'下转'};
const presets={};
function experiment(id,chapter,time,title,kind,rule,description,marks,featured,extra={}) {
  const mark=marks[featured];
  presets[id]={id,chapter,time,title,kind,rule,description,marks,bookmark:mark[0],label:mark[1],
    birds:[[0,0,0,3]],presentation:'overhead',...extra};
}
const twin=(x,z)=>[[0,0,0,1],[x,z,0,2]];
experiment('solo',0,'0:10','单鸡长路','binary','RL','白色羊毛记下鸡走过的格子。走到第 9,977 步后，同一段 104 步的动作沿对角线重复，每轮在两个轴上各前进两格。',
  [[267,'早期花纹'],[9977,'长路起点'],[10081,'一个周期'],[12000,'斜向长路'],[12300,'视频远景']],3);
experiment('four',0,'1:10','四色对称花纹','cycle','LLRR','脚下的颜色沿草地、橙、蓝、红循环。前两种颜色向左转，后两种向右转，散开的轨迹一次次长回成对的花纹。',
  [[9,'前九步'],[226,'第一圈'],[18654,'扩张'],[44351,'对称花纹']],3);
experiment('nine',0,'1:40','九色方阵','cycle','LRRRRRLLR','九种格子状态填出蓝色方阵。留意方阵内部沿对角线分叉的细纹。',[[20000,'形成方阵'],[200000,'对角分枝'],[520000,'展开全图']],1);
experiment('triangle',0,'1:47','十二色三角','cycle','RRLLLRLLLRRR','同一只鸡沿着细边反复折返，宽阔的黄色区域从三角形一侧开始填充。',[[18000,'三角轮廓'],[100000,'黄色斜边'],[340000,'三角填充']],2);
experiment('diamonds',0,'1:54','十一色套菱形','cycle','LRRRRLLLRRR','蓝色底面逐渐扩大，橙色和粉色的细线在里面画出一层又一层菱形。',[[40000,'内圈'],[140000,'多层菱形'],[500000,'展开全图']],2);
experiment('blackroad',0,'2:02','十色宽路','cycle','RRLRLLRLRR','最初的颜色聚成一团。继续运行，鸡会从团块的一侧走出带品红边线的黑色宽路。',[[100000,'混沌团块'],[250000,'宽路出现'],[285000,'黑色长路']],2);
experiment('fibonacci',1,'2:21','斐波那契螺旋','machine','LLRS','除了脚下是否有色，鸡还记得自己正在用 A 表还是 B 表。正方形依次向外生长，相邻大正方形的边长比逐渐接近 1.618。',
  [[13,'交替写入'],[660,'小正方形'],[12255,'方块接续'],[60220,'螺旋外形']],3,{inks:[5,8]});
experiment('snow',1,'2:49','双表雪花','machine','RRLL','A 表遇到草地时右转并留白，B 表在草地上左转铺色。鸡在已经铺过的格子上反复改色，细密的斜纹沿着蓝色分枝向外延伸。',[[5000,'最初分叉'],[28000,'斜纹生长'],[98000,'雪花全貌'],[260000,'继续扩张']],2,{inks:[2,11],writes:[0,1,1,1]});
experiment('counter',1,'2:57','二进制计数器','cycle','RS','草地右转，蓝块直行。中心两侧各有一份二进制数，最靠近中心的是最低位。鸡在两端往返，抹掉连续的 1，再把遇到的 0 写成 1。',
  [[16,'写出 3'],[28,'进位到 4'],[353,'传递进位'],[1020,'写出 128'],[1924,'两列数带']],4,{colours:[0,2]});
experiment('tower',2,'3:10','四色直塔','volume','RDUU','蜜蜂读所在体素的颜色，按自身的朝向右转、下转或上转，再飞一格。杂乱团块上方逐渐竖起一座直塔。',[[157,'最初的方块'],[582,'小团块'],[10531,'塔基'],[11174,'直塔'],[12038,'继续向上']],3);
experiment('slant',2,'3:27','四色斜塔','volume','RDRL','改动后两种颜色的转向，蜜蜂会飞出另一条细长的彩色塔身。可以拖动画面检查它在三个轴上的位置。',[[900,'塔基生长'],[6500,'开始伸展'],[12038,'斜塔']],2);
experiment('airroad',2,'3:32','五色空中长路','volume','RLDUR','五种状态在空中堆出不规则的体素团。约十二万两千步后，团块的一侧伸出长路。',[[27020,'团块成形'],[104462,'十万步'],[122000,'长路附近'],[125950,'空中长路']],3);
experiment('seeds',3,'3:44','65,536 种起始地面','seeds','RL','每个小格代表一种 4×4 涂法。时间轴前移时，已经进入 104 步长路周期的涂法变为金色。点图可挑选一块地，也可在下方亲手涂色。',
  [[815,'最早一批'],[5257,'逐渐变黄'],[90557,'最后几块'],[103400,'全部进入长路']],1,{range:103400});
experiment('reverse',3,'4:06','倒走拆路','binary','RL','从建好的白色长路开始倒放。每次回到上一个格子，恢复原色和朝向，直到一块羊毛也不剩。',[[12300,'倒放起点'],[9977,'拆回团块'],[6196,'逐格撤回'],[0,'草地复原']],0,{backward:true});
experiment('neighbors',4,'4:21','并排起跑','binary','RL','两只鸡共用草地。只要脚下有羊毛就左转并擦去。并排出发时，第 14 步地面复原，第 28 步连朝向也回到最初。',[[8,'交叉涂色'],[14,'草地复原'],[28,'完整周期'],[56,'再次复原']],1,{birds:twin(1,0),presentation:'follow'});
experiment('rhombus',4,'4:35','一前一后的菱形','binary','RL','把两只鸡改成一前一后，它们沿两条颜色不同的边走动，围出的菱形一圈比一圈大。',[[1245,'菱形边缘'],[12632,'扩大的菱形'],[50000,'继续扩张']],1,{birds:twin(0,1)});
experiment('encounter',4,'4:40','混沌相遇','binary','RL','两只鸡先留下交错的两色方块，第 7,798 步迎面交错。沿着彼此的来路，它们会逐块拆干净整个图案。',[[687,'轨迹相接'],[7798,'迎面相遇'],[10715,'拆解途中'],[15596,'草地复原'],[31192,'完整周期']],1,{birds:twin(8,5)});
experiment('highway',4,'4:58','双鸡追路','binary','RL','蓝鸡从橙鸡以东 18 格、以南 3 格处同向出发。它沿着橙色长路追上来，在路头相遇。拆完以后，两只鸡又在另一侧造出镜像长路。',
  [[4065,'橙鸡修路'],[10880,'蓝鸡沿路追赶'],[11908,'截图时刻'],[12074,'路头相遇'],[15705,'倒拆长路'],[24148,'第一次清空'],[28971,'镜像再建'],[48296,'完整周期']],2,{birds:twin(18,3),presentation:'follow'});
experiment('pairmap',5,'5:57','双鸡起点图谱','atlas','RL','固定第一只鸡在中心，移动第二只鸡，两只都朝北。每一格对应一组实际运行过的起点。点格查看结局，打开该起点就能重演。',[[5,'邻近起点'],[15,'扩大搜索'],[30,'全部起点']],2,{range:30});
experiment('record',5,'6:33','千格长路','binary','RL','原片另举了一条约 1,100 格长的路，图中标出的蓝鸡起点在东 16、南 17 格。这组在第 154,876 步首次清空，第 309,752 步完整复原。它与对称起点并列原片 ±30 格图谱中实测的最长周期。',[[60000,'长路延伸'],[61610,'长路远端'],[77438,'迎面交错'],[100000,'沿路拆除'],[154876,'第一次清空'],[232314,'镜像相遇'],[309752,'完整周期']],0,{birds:twin(16,17)});
experiment('closing',5,'6:47','片尾的三块白羊毛','binary','RL','从片尾画面的三块白羊毛和一只鸡出发。可以逐步观察这片地接下来会怎样变化。',[[0,'片尾起点'],[3,'最初三步'],[111,'继续行走'],[12000,'后续轨迹']],0,{seedPoints:[[-1,-1],[1,-1],[0,-2]],presentation:'follow'});
experiment('opening',0,'0:00','开场 · 追上修路的鸡','binary','RL','片头先展示两只鸡在长路上迎面交错。跳到相遇前，再单步看它们怎样沿对方铺过的格子拆回去。',[[11908,'追至路头'],[12074,'迎面交错'],[15000,'沿路拆回'],[24148,'地面清空']],0,{birds:twin(18,3),presentation:'follow'});
experiment('oneblock',3,'4:33','在路上放一块羊毛','binary','RL','在鸡正前方两格预先铺上白羊毛。这个起点在第 310 步进入长路周期，空地起跑则需要 9,977 步。把方块挪动一格，可以比较两条路从何时开始重复。',[[0,'一块白羊毛'],[14,'开始绕行'],[179,'原片花纹'],[310,'长路起点'],[2700,'长路展开']],0,{seedPoints:[[0,-2]]});
const loopRecord=318376;
const recordExplanation='两只鸡都朝北，从空地出发。每一步两只鸡各走一次。原片 ±30 格图谱内实测最长为 309,752 步，搜索范围扩到每轴 38 格时，首次找到与片中 318,376 步读数吻合的起点。';
experiment('longest',5,'8:30','318,376 步循环','binary','RL','蓝鸡在橙鸡以东 38 格、以北 31 格。'+recordExplanation,
  [[0,'两鸡起点'],[loopRecord/4,'迎面交错'],[loopRecord/2,'首次清空'],[3*loopRecord/4,'另一侧交错'],[loopRecord,'完整复原']],0,{birds:twin(38,-31),verifiedPeriod:loopRecord});
Object.assign(presets.closing,{title:'片尾彩蛋 · 方块拼字',kind:'plot',description:'四块白羊毛之后，片尾的鸡在第 267 步写完 SUBSCRIBE。按画面重建字形与进度，绘字路线由目标像素生成。打开画板可以改字、逐格改笔画，也可以让普通转向规则接手这张图。',seedPoints:undefined,cells:[[0,0,-1,3],[-1,0,1,3],[1,0,1,3],[0,0,3,3]],birds:[[1,3,0,3]],plot:{text:'SUBSCRIBE',colour:3,x:-26,z:-14,pace:267,order:'nearest',lead:[[1,0,3,3],[1,0,4,3],[0,0,4,3]],leadSteps:6},marks:[[0,'四块白羊毛'],[6,'起点的方块'],[111,'字母成形'],[259,'最后几笔'],[267,'片尾全图']],bookmark:267,label:'片尾全图',presentation:'overhead'});
Object.assign(presets.slant,{title:'四色斜坡',description:'把转向改为右、下、右、左，蜜蜂会飞出一道斜坡。旋转镜头或逐层打开画板，可以检查横向与高度的变化。',marks:[[900,'小团块'],[6500,'斜坡伸展'],[12038,'斜坡全景']],label:'斜坡全景'});
presets.solo.marks.unshift([0,'空地起跑'],[4,'四步回到白格'],[5,'第一次左转']);
presets.seeds.description+=' 原片指出，这 65,536 种起点都能修出长路，更大范围的有限涂法仍是开放问题。';
presets.triangle.description+=' 原始起点附有三个实算存档，可直接查看第 1,000 亿、3,000 亿和 1 万亿步，再往前或往后走。';
presets.closing.plot.order='film';
presets.closing.description='从四块白羊毛开始，鸡在第 267 步拼出原片的「订阅」字样（SUBSCRIBE）。字形和可见笔画的出现时间取自原片。画外的第一个 S 参照第二个 S 补全，帧间鸡的位置由程序推算。你可以改字、涂掉笔画，或把拼好的图交给转向规则继续走。';
presets.reverse.description='可以逐步倒放，也可以点「让鸡掉头拆路」。掉头会复制当前地面，把鸡放回刚离开的格子，面向来路。它随后用同样的两条规则向前走，逐格恢复地面。';
presets.highway.description+=' 蓝鸡沿现成道路追赶时，推进速度约为独自修路的五倍。';
presets.pairmap.description+=' 棋盘同色的 1,860 个起点均未拆净，异色起点约九成会拆净。';
const originalTimes={solo:'0:24',four:'1:25',nine:'2:01',triangle:'2:09',diamonds:'2:15',blackroad:'2:23',fibonacci:'2:42',snow:'3:20',counter:'3:27',tower:'3:42',slant:'4:05',airroad:'4:13',seeds:'4:43',reverse:'5:14',neighbors:'5:46',rhombus:'5:54',encounter:'6:06',highway:'6:39',pairmap:'7:49',record:'8:36',closing:'8:51'};
for(const [id,time] of Object.entries(originalTimes))presets[id].time=time;
experiment('shared',4,'5:28','两只鸡共用一块地','binary','RL','橙鸡与蓝鸡都识别另一只铺下的羊毛。每一步先移动橙鸡，再移动蓝鸡。把它们摆到同一格或相邻的格子，单步就能看见读写的先后。',[[0,'两鸡起点'],[1,'各走一步'],[8,'两色交错'],[16,'再追一步']],0,{birds:twin(1,0),presentation:'follow'});
const timeSeconds=t=>t.split(':').reduce((n,v)=>60*n+Number(v),0);
const filmScenes=Object.keys(presets).sort((a,b)=>timeSeconds(presets[a].time)-timeSeconds(presets[b].time));
presets.longestMirror={...presets.longest,id:'longestMirror',baseId:'longest',title:'318,376 步循环 · 对称起点',birds:twin(-38,31),description:'蓝鸡在橙鸡以西 38 格、以南 31 格。'+recordExplanation};
experiment('widepairmap',5,'7:49','双鸡起点图谱 · 扩展至 40 格','atlas','RL','虚线框标出原片东西南北各 30 格的范围。框外也按相同规则逐格演算。点击「定位 318,376 步」可查看纪录起点在图上的位置。',[[15,'邻近起点'],[30,'原片范围'],[38,'首次找到纪录'],[40,'扩展全图']],3,{range:40,baseId:'pairmap'});
