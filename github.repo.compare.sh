#!/bin/bash

help() {
    echo ""
    echo "$0 [-h] [-v] [-s name|creat|push|star|fork|size] [-d] [-c] [-n] [-r] [-l N] repos"
    echo "   -h: help"
    echo "   -v: verbose"
    echo "   -s <sort-key>: name|create|push|star(默认)|fork|size"
    echo "   -d: delete cache file(s) for specified repos"
    echo "   -m: more info, 增加 release/tag 信息"
    echo "   -n: CreateDate Until Years，number|chart（默认）"
    echo "   -r: 逆序输出（从小到大），默认从大到小"
    echo "   -t: output markdown Table"
    echo "   -l <N>: 只显示 top N 结果（默认显示全部）"
    echo "   repos "
}

check_cache() {
    local file_path="$1"
    local file_type="$2"
    if [ -f "$file_path" ]; then
        if [[ "$OSTYPE" == "darwin"* ]]; then
            # macOS
            file_mtime=$(stat -f %m "$file_path")
        else
            # Linux
            file_mtime=$(stat -c %Y "$file_path")
        fi

        time_diff=$(( $(date +%s) - $file_mtime ))

        # 7 天有效期
        if [ $time_diff -le $((60*60*24*7)) ]; then
            echo "使用 $file_type 缓存: $file_path -- TimeDiff: $time_diff";
        else
            if [ $verbose == YES ]; then echo "删除 $file_type 缓存: $file_path"; fi
            rm -f "$file_path"
        fi
    else
        if [ $verbose == YES ]; then echo "未发现 $file_type 缓存: $file_path"; fi
    fi
}

sortkey_name="2"
sortkey_star="3"
sortkey_fork="4"
sortkey_size="5"
sortkey_create_date="6"
sortkey_push_date="7"
sortkey=$sortkey_star

verbose=NO
mdtable=NO
number=NO
more_info=NO
top_n=0
delete_mode=NO

# 从大到小、从新到旧 —— sort 命令的逆序是普通理解的正序
reverse_sort=' -r '

signature="~~~ 采样时间: $(date +%Y-%m-%d)"

while getopts ":hvds:mnrtl:" arg
do
    case $arg in
    s)
      if [ $OPTARG == "name" ];then
        sortkey=$sortkey_name
        signature=$signature"; 排序：$OPTARG"
      fi
      if [ $OPTARG == "create" ];then
        sortkey=$sortkey_create_date
        signature=$signature"; 排序：$OPTARG datetime"
      fi
      if [ $OPTARG == "push" ];then
        sortkey=$sortkey_push_date
        signature=$signature"; 排序：$OPTARG datetime"
      fi
      if [ $OPTARG == "star" ];then
        sortkey=$sortkey_star
        signature=$signature"; 排序：$OPTARG counts"
      fi
      if [ $OPTARG == "fork" ];then
        sortkey=$sortkey_fork
        signature=$signature"; 排序：$OPTARG counts"
      fi
      if [ $OPTARG == "size" ];then
        sortkey=$sortkey_size
        signature=$signature"; 排序：$OPTARG counts"
      fi
      ;;
    t)
        mdtable=YES
        ;;
    n)
        number=YES
        ;;
    d)
        delete_mode=YES
        ;;
    v)
        verbose=YES
        ;;
    r)
        # 普通理解的逆序是 sort 命令的正序
        reverse_sort=' '
        ;;
    m)
        more_info=YES
        ;;
    l)
        top_n=$OPTARG
        ;;
    h)
        help
        exit
    esac
done

shift `expr $OPTIND - 1` 

if [ ! -d ~/.grc ]; then
  mkdir ~/.grc
fi

# 检查重复入参
if [ $# -gt 1 ]; then
  declare -A seen
  duplicates=()
  unique_repos=()
  for repo in "$@"; do
    if [[ -n "${seen[$repo]}" ]]; then
      duplicates+=("$repo")
    else
      seen[$repo]=1
      unique_repos+=("$repo")
    fi
  done
  if [ ${#duplicates[@]} -gt 0 ]; then
    echo "⚠️  检测到重复 repo (共 ${#duplicates[@]} 个去重前，${#unique_repos[@]} 个去重后):"
    for dup in "${duplicates[@]}"; do echo "   - $dup"; done
    echo ""
    echo "去重后命令:"
    cmd="$(basename "$0") \\"
    for ((i=0; i<${#unique_repos[@]}; i++)); do
      if [ $i -eq $((${#unique_repos[@]} - 1)) ]; then
        cmd="${cmd}"$'\n'"${unique_repos[$i]}"
      else
        cmd="${cmd}"$'\n'"${unique_repos[$i]} \\"
      fi
    done
    echo -e "$cmd"
    if command -v xclip >/dev/null 2>&1; then
      echo -e "$cmd" | xclip -selection c 2>/dev/null
      echo "已复制到 linux 剪贴板"
    elif command -v pbcopy >/dev/null 2>&1; then
      echo -e "$cmd" | pbcopy
      echo "已复制到 macOS 剪贴板"
    fi
    exit 0
  fi
fi

created_array=()
star_array=()
extracted=0

rm -f ~/.grc/.temp

echo ""

if [ $# != 0 ]; then
    for repo in $*
    do
      info_file=~/.grc/${repo//\//_}
      rels_file=~/.grc/${repo//\//_}_release
      tags_file=~/.grc/${repo//\//_}_tag
      echo ""
      echo "====================== $repo"
      check_cache "$info_file" "info"

      if [ ! -f $info_file ]; then
        echo "获取 info data: curl -o $info_file -s https://api.github.com/repos/$repo"
        retry=0
        while [ $retry -lt 3 ]; do
          curl -o $info_file -s https://api.github.com/repos/$repo
          # curl 成功下载后，还需验证内容包含有效 id（GitHub 可能返回 rate limit 等错误 JSON）
          if grep -q '^  "id":' $info_file 2>/dev/null; then
            echo "下载成功"
            sleep 1
            break
          else
            retry=$((retry + 1))
            if [ $retry -lt 3 ]; then
              echo "下载失败或内容异常，${retry}/3，1-5秒后重试..."
              sleep $((RANDOM % 5 + 1))
            else
              echo "下载失败，已重试3次，跳过 $repo"
              rm -f $info_file
            fi
          fi
        done
      fi

      if [ ! -f $info_file ];then
        echo "无法下载 $repo 的信息"
        # 继续循环
        continue
      fi

      # 检测是否单行 JSON（多行格式的 JSON 首行是 {，超过一行说明不是单行）
      line_count=$(wc -l < "$info_file")
      if [ "$line_count" -le 1 ]; then
        echo "检测到单行 JSON，重新下载: $info_file"
        rm -f "$info_file"
        retry=0
        while [ $retry -lt 3 ]; do
          curl -o $info_file -s https://api.github.com/repos/$repo
          sleep 1
          if grep -q '^  "id":' "$info_file" 2>/dev/null; then
            echo "重新下载成功"
            break
          else
            retry=$((retry + 1))
            if [ $retry -lt 3 ]; then
              sleep $((RANDOM % 5 + 1))
            else
              echo "重新下载失败，跳过 $repo"
              rm -f "$info_file"
            fi
          fi
        done
      fi

      if [ ! -f "$info_file" ]; then
        echo "无法获取 $repo 的有效信息"
        continue
      fi

      # 提取信息
      cat $info_file | grep -e '^  "name":' -e '^  "created_at' -e '^  "pushed_at' -e '^  "stargazers_count' -e '^  "forks_count' -e '^  "size":'| sed 's/[,:"]//g' | sed "s#\$# ${repo}#" >> ~/.grc/.temp
      # 成功提取到 stargazers_count 才计数（不限制行首，以兼容单行 JSON）
      if grep -q 'stargazers_count' "$info_file" 2>/dev/null; then
        extracted=$((extracted + 1))
      fi
      # License 有可能空，需要单独提取
      cat $info_file | grep -e '^    "key":' >/dev/null
      if [ $? -ne 0 ]; then
        echo  "    license null ${repo}" >> ~/.grc/.temp
      else
        cat $info_file | grep -e '^    "key":' | sed 's/[,:"]//g' | sed "s#\$# ${repo}#" >> ~/.grc/.temp
      fi 

      # info (release、tag）等需要在另外页面提取，并且缓存7天
      if [ "$more_info" == "YES" ]; then
        check_cache "$rels_file" "release"

        if [ ! -f $rels_file ]; then
          # 此时如果还没有此文件，则需要联网获取
          if [ $verbose == YES ]; then
            echo "获取 release data: curl -o $rels_file -s https://api.github.com/repos/$repo/releases"
          fi
          retry=0
          while [ $retry -lt 3 ]; do
            if curl -o $rels_file -s https://api.github.com/repos/$repo/releases; then
              sleep 1
              break
            else
              retry=$((retry + 1))
              if [ $retry -lt 3 ]; then
                echo "下载失败，${retry}/3，1-5秒后重试..."
                sleep $((RANDOM % 5 + 1))
              else
                echo "下载失败，已重试3次，跳过 releases"
              fi
            fi
          done
        fi

        # 提取第一次出现的 tag_name 和 created_at 两行信息
        if [ -s $rels_file ]; then
        
          # 某些 repo 不发布 releases，此时会返回一个空数组，它是无法提取信息的
          if ! grep -q '^ *{' $rels_file ; then
            # 从 tags 尝试获取
            if [ "$more_info" == "YES" ]; then
              check_cache "$tags_file" "tag"

              if [ ! -f $tags_file ]; then
                if [ $verbose == YES ]; then
                  echo "获取 tag data: curl -o $tags_file -s https://api.github.com/repos/$repo/tags"
                fi
                retry=0
                while [ $retry -lt 3 ]; do
                  if curl -o $tags_file -s https://api.github.com/repos/$repo/tags; then
                    sleep 1
                    break
                  else
                    retry=$((retry + 1))
                    if [ $retry -lt 3 ]; then
                      echo "下载失败，${retry}/3，1-5秒后重试..."
                      sleep $((RANDOM % 5 + 1))
                    else
                      echo "下载失败，已重试3次，跳过 tags"
                    fi
                  fi
                done
              fi
              cat $tags_file | grep -e '"name":' |sed 's/name/last_ver_name/g' | sed 's/[,:"]//g' | sed "s#\$# ${repo}#" | head -n 2 >> ~/.grc/.temp
            fi
          else
            cat $rels_file | grep -e '"tag_name":' -e '"created_at":'|sed 's/tag_name/last_ver_name/g' |sed 's/created_at/last_ver_date/g' | sed 's/[,:"]//g' | sed "s#\$# ${repo}#" | head -n 2 >> ~/.grc/.temp
          fi
        else
          echo "release 信息异常获取异常，请重试"
        fi
      fi
    done

    # 删除指定 repos 的缓存文件
    if [ "$delete_mode" == "YES" ]; then
      for repo in $*
      do
        info_file=~/.grc/${repo//\//_}
        rels_file=~/.grc/${repo//\//_}_release
        tags_file=~/.grc/${repo//\//_}_tag
        rm -f "$info_file" "$rels_file" "$tags_file"
        echo "已删除缓存: $repo"
      done
      exit 0
    fi
fi

if [ $verbose == YES ]; then
echo -e "\n临时文件内容："
echo "============================="
cat ~/.grc/.temp
echo "============================="
fi

# macOS 默认使用 BSD awk，统一到 gawk
cat ~/.grc/.temp |gawk -v mdtable=$mdtable -v number=$number  -v moreinfo=$more_info -v verbose=$verbose '
function date_to_timestamp(date_time) {
  # 将日期和时间分割成各个部分
  year = substr(date_time, 1, 4)
  month = substr(date_time, 6, 2)
  day = substr(date_time, 9, 2)
  hour = substr(date_time, 12, 2)
  minute = substr(date_time, 14, 2)
  second = substr(date_time, 16, 2)

  # 计算时间戳
  timestamp = mktime(year" "month" "day" "hour" "minute" "second)

  # 返回时间戳
  return timestamp
}

/^  name/{ 
  names[$3] = $2
  last_ver_name[$3] = "-"
  last_ver_date[$3] = "-"
}

/^    key/ { 
  licenses[$3] = $2
}

/created_at/{ 
  creats[$3] = substr($2,1,10)
  diffyear= strtonum(sprintf("%.0f", (systime() - date_to_timestamp($2))/(365 * 24 * 60 * 60) ))
  if ( number == "NO" ){
    diffstr = ""
    for (i=1; i<= diffyear; i++){diffstr = diffstr"="}
    diffyears[$3] = diffstr
  }else{
    diffyears[$3] = "("diffyear")"
  }
}

/pushed_at/{ 
  pushs[$3] = substr($2,1,10)
}

/stargazers_count/{ 
  stars[$3] = sprintf("%.1f", $2/1000)
}

/forks_count/{ 
  forks[$3] = sprintf("%.1f", $2/1000)
}

/^  size/ { 
  sizes[$3] = sprintf("%.1f", $2/1024)
}

/last_ver_name/ { 
  last_ver_name[$3] = $2
}

/last_ver_date/ { 
  # 取 $2 的前 10 个字符，表示日期格式为 YYYY-MM-DD
  # $2 = "2023-04-15T12:34:56Z" -> $2 = "2023-04-15"
  last_ver_date[$3] = substr($2,1,10)
}

END{
  # 此处 header 中添加 NO，但 data 中不需要，因为后面还要 sort
  if ( moreinfo == "YES" ){
    if ( mdtable == "YES" ){
      print "NO|Repo|Author|Star/k|Fork/k|Size/M|CreateDate|LatestVer|LatestVerAt|LatestPush|License|"
      print "--|----|------|------|------|------|----------|---------|-----------|----------|-------|"
      for (k in stars){ print "|",names[k],"|",is[1],"|",stars[k],"|",forks[k],"|",sizes[k],"|",creats[k]""diffyears[k],"|",last_ver_name[k],"|",last_ver_date[k],"|",pushs[k],"|",licenses[k],"|","["k"](https://github.com/"k")","|"}
    }else{
      print "NO Repo Author Star/k Fork/k Size/M CreateDate LatestVer LatestVerAt LatestPush License"
      for (k in stars){ split(k,is,"/"); print names[k],is[1],stars[k],forks[k],sizes[k],creats[k]""diffyears[k],last_ver_name[k],last_ver_date[k],pushs[k],licenses[k]}
    }
  }else{
    if ( mdtable == "YES" ){
      print "NO|Repo|Author|Star/k|Fork/k|Size/M|CreateDate|LatestPush|License|"
      print "--|----|------|------|------|------|----------|----------|-------|"
      for (k in stars){ print "|",names[k],"|",is[1],"|",stars[k],"|",forks[k],"|",sizes[k],"|",creats[k]""diffyears[k],"|",pushs[k],"|",licenses[k],"|","["k"](https://github.com/"k")","|"}
    }else{
      print "NO Repo Author Star/k Fork/k Size/M CreateDate LatestPush License"
      for (k in stars){ split(k,is,"/"); print names[k],is[1],stars[k],forks[k],sizes[k],creats[k]""diffyears[k],pushs[k],licenses[k]}
    }
  }
}
' > ~/.grc/.output


if [ $verbose == YES ]; then
echo -e "\n输出结果："
echo "======================"
cat ~/.grc/.output
echo "======================"
echo "sortkey: $sortkey"
echo "reverse_sort: $reverse_sort"
fi

if [ $sortkey == $sortkey_create_date ] || [ $sortkey == $sortkey_push_date ]; then
  # 日期排序：使用字典序，不加 -n
  sort_opt=""
else
  # 数值排序：star/fork/size/name
  sort_opt="-n"
fi
if [ $mdtable == 'YES' ];then
  if [ "$top_n" -gt 0 ] 2>/dev/null; then
    cat ~/.grc/.output |(sed -u 2q; sort $reverse_sort $sort_opt -k"`expr $sortkey \* 2`"|nl|head -n $top_n)|sed 's#^#|#'| tee ~/.grc/.temp
  else
    cat ~/.grc/.output |(sed -u 2q; sort $reverse_sort $sort_opt -k"`expr $sortkey \* 2`"|nl)|sed 's#^#|#'| tee ~/.grc/.temp
  fi
  echo -e "\n"  |tee -a ~/.grc/.temp
else
  OS=$(uname)
  if [ "$OS" = "Darwin" ]; then
    echo "This is macOS"
    if [ "$top_n" -gt 0 ] 2>/dev/null; then
      { head -n 1; tail -n +1 | sort $reverse_sort $sort_opt -k$(($sortkey)) | awk '{printf "%5d  %s\n", NR, $0}' | head -n $top_n; } < ~/.grc/.output | columnrs | tee ~/.grc/.temp
    else
      { head -n 1; tail -n +1 | sort $reverse_sort $sort_opt -k$(($sortkey)) | awk '{printf "%5d  %s\n", NR, $0}'; } < ~/.grc/.output | columnrs | tee ~/.grc/.temp
    fi
  elif [ "$OS" = "Linux" ]; then
    echo "This is Linux"
    if [ "$top_n" -gt 0 ] 2>/dev/null; then
      cat ~/.grc/.output |(sed -u 1q; sort $reverse_sort $sort_opt -k"$sortkey"|nl|head -n $top_n) |  columnrs |  tee ~/.grc/.temp
    else
      cat ~/.grc/.output |(sed -u 1q; sort $reverse_sort $sort_opt -k"$sortkey"|nl) |  columnrs |  tee ~/.grc/.temp
    fi
  else
      echo "Unknown OS: $OS"
  fi
fi

echo -e $signature |tee -a ~/.grc/.temp

echo "共 $# 个 repo (入参)，实际提取到 $extracted 个"
if command -v xclip >/dev/null 2>&1; then
  # Linux X11 剪贴板
  cat ~/.grc/.temp |xclip -selection c 2>/dev/null
  echo -e "\n已复制到 linux 剪贴板"
elif command -v pbcopy >/dev/null 2>&1; then
  # macOS 剪贴板
  cat ~/.grc/.temp | pbcopy
  echo -e "\n已复制到 macOS 剪贴板"
else
  echo "未找到剪贴板工具 (xclip 或 pbcopy)"
fi


rm -f ~/.grc/.temp

